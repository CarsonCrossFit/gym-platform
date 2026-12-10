import "server-only";
import { randomBytes } from "node:crypto";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { money } from "@/lib/utils";
import { requireStripe, gymOpts, platformFeePercent, ensureCustomer, priceFor, BillingError, cardsReady, assertGym } from "@/lib/stripe";
import { addDays, firstChargeDate, addPeriods, isRecurring } from "@/lib/billing-rules";
import { zonedTime } from "@/lib/time";
import { logBillingEvent, defaultPayer } from "@/lib/billing";

type Admin = ReturnType<typeof supabaseAdmin>;
export type SwitchStatus = "waiting" | "invited" | "scheduled" | "failed" | "skipped";
const OPEN: SwitchStatus[] = ["waiting", "invited", "failed"];
const PAID_KINDS = ["recurring", "per_week", "youth"];

async function gymInfo(admin: Admin, gymId: string) {
  const [{ data: g }, { data: s }, { data: sw }] = await Promise.all([
    admin.from("gyms").select("name, slug").eq("id", gymId).single(),
    admin.from("gym_settings").select("brand, contact").eq("gym_id", gymId).single(),
    admin.from("golive_items").select("detail").eq("gym_id", gymId).eq("key", "switch_date").maybeSingle(),
  ]);
  const tz = ((s?.contact as Record<string, string> | null)?.timezone) || "America/Los_Angeles";
  return {
    name: ((s?.brand as { name?: string } | null)?.name) || g?.name || "the gym",
    tz,
    today: new Date().toLocaleDateString("en-CA", { timeZone: tz }),
    switchDate: ((sw?.detail as { date?: string } | null)?.date) ?? null,
  };
}

const perLabel = (interval: string | null) => (interval === "week" ? "a week" : interval === "year" ? "a year" : "a month");
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

/** Earliest first charge here: the switch date, and never today or earlier (or while frozen). */
function earliestCharge(today: string, switchDate: string | null, frozenUntil: string | null) {
  let e = addDays(today, 1);
  if (switchDate && switchDate > e) e = switchDate;
  if (frozenUntil && frozenUntil > e) e = frozenUntil;
  return e;
}

/**
 * Makes a switch row for every membership still billed in Kilo (active, past due or frozen, on a
 * recurring plan). Rows whose membership was cancelled in Kilo since are marked skipped.
 */
export async function prepareSwitch(gymId: string) {
  const admin = supabaseAdmin();
  const { data: ms } = await admin.from("memberships")
    .select("id, person_id, payer_person_id, status, plans!inner(kind, interval)")
    .eq("gym_id", gymId).eq("billing", "external").eq("is_sample", false).in("status", ["active", "past_due", "frozen"]);
  const eligible = (ms ?? []).filter((m) => {
    const pl = m.plans as unknown as { kind: string; interval: string | null };
    return PAID_KINDS.includes(pl.kind) && isRecurring(pl.interval);
  });
  const { data: existing } = await admin.from("billing_switch").select("membership_id, status").eq("gym_id", gymId);
  const have = new Map((existing ?? []).map((r) => [r.membership_id, r.status]));
  let added = 0;
  for (const m of eligible) {
    if (have.has(m.id)) continue;
    const payer = m.payer_person_id ?? (await defaultPayer(admin, m.person_id));
    const { error } = await admin.from("billing_switch").insert({ membership_id: m.id, gym_id: gymId, payer_id: payer, token: randomBytes(18).toString("base64url") });
    if (!error) added++;
  }
  const keep = new Set(eligible.map((m) => m.id));
  const gone = (existing ?? []).filter((r) => OPEN.includes(r.status as SwitchStatus) && !keep.has(r.membership_id)).map((r) => r.membership_id);
  if (gone.length) await admin.from("billing_switch").update({ status: "skipped", error: "No longer active in Kilo", updated_at: new Date().toISOString() }).in("membership_id", gone);
  return { added, skipped: gone.length, total: eligible.length };
}

type Line = { membershipId: string; personName: string; plan: string; cents: number; interval: string | null; first: string };

/** What a payer is switching: every open row they pay for, with the first charge date here. */
async function payerLines(admin: Admin, gymId: string, payerId: string, statuses: SwitchStatus[] = OPEN) {
  const info = await gymInfo(admin, gymId);
  const { data: rows } = await admin.from("billing_switch").select("membership_id, token, status, first_charge_date").eq("payer_id", payerId).in("status", statuses);
  const lines: Line[] = [];
  for (const r of rows ?? []) {
    const { data: m } = await admin.from("memberships").select("id, price_cents, next_bill_date, frozen_until, people!memberships_person_id_fkey(first_name, last_name), plans(name, price_cents, interval)").eq("id", r.membership_id).single();
    if (!m) continue;
    const pl = m.plans as unknown as { name: string; price_cents: number; interval: string | null };
    const pp = m.people as unknown as { first_name: string; last_name: string } | null;
    const first = r.first_charge_date ?? firstChargeDate(m.next_bill_date, pl.interval, earliestCharge(info.today, info.switchDate, m.frozen_until));
    lines.push({ membershipId: m.id, personName: pp ? `${pp.first_name} ${pp.last_name}`.trim() : "", plan: pl.name, cents: m.price_cents ?? pl.price_cents, interval: pl.interval, first });
  }
  return { info, rows: rows ?? [], lines };
}

/** The member-facing page behind a secure link (no login). */
export async function switchPageData(token: string) {
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("billing_switch").select("gym_id, payer_id, status").eq("token", token).maybeSingle();
  if (!row) return null;
  const { data: payer } = await admin.from("people").select("first_name, preferred_name").eq("id", row.payer_id).single();
  const open = await payerLines(admin, row.gym_id, row.payer_id);
  const done = await payerLines(admin, row.gym_id, row.payer_id, ["scheduled"]);
  const { data: s } = await admin.from("gym_settings").select("brand").eq("gym_id", row.gym_id).single();
  return {
    gymName: open.info.name, logo: ((s?.brand as { logo_url?: string } | null)?.logo_url) ?? null,
    firstName: payer?.preferred_name || payer?.first_name || "there",
    open: open.lines, done: done.lines, skipped: row.status === "skipped" && !open.lines.length && !done.lines.length,
    cardsOn: await cardsReady(row.gym_id),
  };
}

/** Starts Stripe's secure "save your card" page for everything this payer is switching. */
export async function createSwitchCheckout(token: string, desk = false) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("billing_switch").select("gym_id, payer_id").eq("token", token).maybeSingle();
  if (!row) throw new BillingError("This link isn't valid any more. Ask the front desk for a new one.");
  const { customerId } = await ensureCustomer(row.payer_id);
  const meta = { kind: "switch", gym_id: row.gym_id, payer_id: row.payer_id, token, method: desk ? "desk" : "link" };
  const back = `${siteUrl()}/switch/${token}`;
  const session = await stripe.checkout.sessions.create({
    mode: "setup", customer: customerId, currency: "usd", metadata: meta, setup_intent_data: { metadata: meta },
    success_url: `${back}?saved=1&session_id={CHECKOUT_SESSION_ID}`, cancel_url: back,
  }, await gymOpts(row.gym_id));
  return session.url!;
}

/** Called when the member finishes Stripe's card page (success page and webhook; safe twice). */
export async function finishSwitchCheckout(session: Stripe.Checkout.Session) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const payerId = session.metadata?.payer_id;
  if (!payerId || !session.setup_intent) return { scheduled: 0 };
  const { data: payer } = await admin.from("people").select("gym_id").eq("id", payerId).maybeSingle();
  if (!payer) return { scheduled: 0 };
  assertGym(payer.gym_id);
  const si = await stripe.setupIntents.retrieve(session.setup_intent as string);
  const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
  if (!pm) return { scheduled: 0 };
  await stripe.customers.update(session.customer as string, { invoice_settings: { default_payment_method: pm } });
  const method = session.metadata?.method === "desk" ? "desk" : "link";
  const { data: rows } = await admin.from("billing_switch").select("membership_id").eq("payer_id", payerId).in("status", OPEN);
  let scheduled = 0;
  for (const r of rows ?? []) {
    const res = await scheduleSwitch(r.membership_id, { paymentMethod: pm, method });
    if (res.ok) scheduled++;
  }
  return { scheduled };
}

/**
 * Moves one membership from Kilo to card billing here: a Stripe subscription whose first charge
 * is the member's next Kilo bill date (rolled to the switch date), so nobody pays twice.
 */
export async function scheduleSwitch(membershipId: string, o: { paymentMethod?: string; method: "link" | "copied" | "desk" }) {
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("billing_switch").select("*").eq("membership_id", membershipId).single();
  if (!row) return { ok: false as const, error: "Not on the switch list." };
  if (row.status === "scheduled") return { ok: true as const, first: row.first_charge_date as string, already: true };
  const fail = async (msg: string) => {
    await admin.from("billing_switch").update({ status: "failed", error: msg, updated_at: new Date().toISOString() }).eq("membership_id", membershipId);
    return { ok: false as const, error: msg };
  };
  try {
    const stripe = requireStripe();
    const info = await gymInfo(admin, row.gym_id);
    const { data: m } = await admin.from("memberships").select("*, plans(id, name, price_cents, interval, stripe_product_id)").eq("id", membershipId).single();
    if (!m) return await fail("Membership not found.");
    if (m.billing === "stripe" && m.stripe_subscription_id) {
      await admin.from("billing_switch").update({ status: "scheduled", stripe_subscription_id: m.stripe_subscription_id, error: null }).eq("membership_id", membershipId);
      return { ok: true as const, first: m.next_bill_date as string, already: true };
    }
    const plan = m.plans as unknown as { id: string; name: string; price_cents: number; interval: string; stripe_product_id: string | null };
    const { customerId } = await ensureCustomer(row.payer_id);
    const opts = await gymOpts(row.gym_id);
    let pm = o.paymentMethod ?? null;
    if (!pm) {
      const c = await stripe.customers.retrieve(customerId, {}, opts);
      const def = !c.deleted ? c.invoice_settings?.default_payment_method : null;
      pm = typeof def === "string" ? def : def?.id ?? null;
      if (!pm) pm = (await stripe.customers.listPaymentMethods(customerId, { limit: 1 }, opts)).data[0]?.id ?? null;
    }
    if (!pm) return await fail("No card saved in Stripe for this member yet.");
    await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pm } }, opts);

    const first = firstChargeDate(m.next_bill_date, plan.interval, earliestCharge(info.today, info.switchDate, m.frozen_until));
    const anchor = Math.floor(zonedTime(first, "09:00", info.tz).getTime() / 1000);
    const natural = Math.floor(zonedTime(addPeriods(info.today, plan.interval, 1), "00:00", info.tz).getTime() / 1000);
    const cents = m.price_cents ?? plan.price_cents;
    const stdPrice = await priceFor(plan.id);  // also makes sure the product exists in Stripe
    let item: Stripe.SubscriptionCreateParams.Item = { price: stdPrice };
    if (cents !== plan.price_cents) {
      // Kilo members on an old (grandfathered) price keep it.
      const { data: pl } = await admin.from("plans").select("stripe_product_id").eq("id", plan.id).single();
      item = { price_data: { currency: "usd", product: pl!.stripe_product_id!, unit_amount: cents, recurring: { interval: plan.interval as "week" | "month" | "year" } } };
    }
    const meta = { gym_id: m.gym_id, person_id: m.person_id, plan_id: plan.id, membership_id: m.id, kind: "membership", switched_from: "kilo" };
    const params: Stripe.SubscriptionCreateParams = {
      customer: customerId, items: [item], default_payment_method: pm, metadata: meta, off_session: true,
      ...(await platformFeePercent(m.gym_id)),
      ...(anchor <= natural ? { billing_cycle_anchor: anchor, proration_behavior: "none" as const } : { trial_end: anchor }),
    };
    const sub = await stripe.subscriptions.create(params, { ...(await gymOpts(m.gym_id)), idempotencyKey: `switch-${m.id}-${first}` });
    await admin.from("memberships").update({
      billing: "stripe", stripe_subscription_id: sub.id, next_bill_date: first, price_cents: cents,
      payer_person_id: row.payer_id === m.person_id ? null : row.payer_id,
    }).eq("id", m.id);
    await admin.from("billing_switch").update({
      status: "scheduled", method: o.method, card_saved_at: new Date().toISOString(), first_charge_date: first,
      stripe_subscription_id: sub.id, error: null, updated_at: new Date().toISOString(),
    }).eq("membership_id", membershipId);
    await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "switched_from_kilo", detail: { first_charge: first, method: o.method, cents } });
    await admin.from("activities").insert({ gym_id: m.gym_id, person_id: m.person_id, kind: "system", body: `Billing moved from Kilo to card here (${o.method === "copied" ? "card copied from Kilo's Stripe" : o.method === "desk" ? "card added at the desk" : "member added their card"}). First charge ${money(cents)} on ${first}.` });
    return { ok: true as const, first };
  } catch (e) {
    const err = e as { message?: string };
    return await fail(err?.message ?? "Stripe error");
  }
}

// ---------------------------------------------------------------------------
// Messages: invites, reminders, notices
// ---------------------------------------------------------------------------

function lineText(l: Line, showName: boolean) {
  return `${showName && l.personName ? `${l.personName}: ` : ""}${l.plan} at ${money(l.cents)} ${perLabel(l.interval)}, next payment ${longDate(l.first)}`;
}

async function queue(admin: Admin, gymId: string, personId: string, kind: "email" | "text", subject: string | null, body: string, actor: string | null) {
  const { data } = await admin.from("activities").insert({
    gym_id: gymId, person_id: personId, kind, subject, body, status: "queued", send_at: new Date().toISOString(),
    is_marketing: false, meta: { switch: true }, created_by: actor,
  }).select("id").single();
  return data?.id as string | undefined;
}

/** Sends (or re-sends) the "add your card" link to each payer. Returns the queued message ids. */
export async function inviteSwitch(gymId: string, o: { membershipIds?: string[]; actor: string | null; reminder?: boolean }) {
  const admin = supabaseAdmin();
  let q = admin.from("billing_switch").select("membership_id, payer_id, token, status, reminders").eq("gym_id", gymId).in("status", OPEN);
  if (o.membershipIds?.length) q = q.in("membership_id", o.membershipIds);
  const { data: rows } = await q;
  const byPayer = new Map<string, typeof rows>();
  for (const r of rows ?? []) byPayer.set(r.payer_id, [...(byPayer.get(r.payer_id) ?? []), r]);
  const ids: string[] = [];
  let payers = 0, noContact = 0;
  for (const [payerId, prs] of byPayer) {
    const { info, lines } = await payerLines(admin, gymId, payerId);
    if (!lines.length) continue;
    const { data: p } = await admin.from("people").select("first_name, email, phone, sms_opt_in, sms_opted_out_at").eq("id", payerId).single();
    const link = `${siteUrl()}/switch/${prs![0].token}`;
    const many = lines.length > 1;
    const list = lines.map((l) => `• ${lineText(l, many)}`).join("\n");
    const earliest = lines.map((l) => l.first).sort()[0];
    const subject = o.reminder ? `Reminder: please add your card for ${info.name}` : `Please re-confirm your card for ${info.name}`;
    const body = `Hi {first_name},\n\n${info.name} is moving to our own app for booking and billing. ${many ? "Your memberships stay" : "Your membership stays"} exactly the same:\n\n${list}\n\nTo keep ${many ? "them" : "it"} going, please add your card in the new app. It takes about a minute:\n${link}\n\nYou won't be charged today. Your next payment comes on ${longDate(earliest)}, the same day as usual, from the new app instead of Kilo. You won't be charged twice for the same month.\n\nQuestions? Just reply to this email or ask us at the front desk.`;
    let sent = false;
    if (p?.email) { const id = await queue(admin, gymId, payerId, "email", subject, body, o.actor); if (id) { ids.push(id); sent = true; } }
    if (p?.phone && p.sms_opt_in && !p.sms_opted_out_at) {
      const text = `${info.name}: ${o.reminder ? "reminder, " : ""}we're moving to our own app. Please add your card so your membership continues (no charge today, next payment ${longDate(earliest)}): ${link} Reply STOP to opt out.`;
      const id = await queue(admin, gymId, payerId, "text", null, text, o.actor);
      if (id) { ids.push(id); sent = true; }
    }
    if (!sent) {
      noContact++;
      await admin.from("activities").insert({ gym_id: gymId, person_id: payerId, kind: "task", body: `No email or text on file: ask them to add their card for the move from Kilo (link: ${link}).`, due_at: new Date().toISOString() });
    }
    payers++;
    const now = new Date().toISOString();
    for (const r of prs!) {
      await admin.from("billing_switch").update(o.reminder
        ? { reminders: (r.reminders as number) + 1, last_reminder_at: now, updated_at: now }
        : { status: r.status === "failed" ? "failed" : "invited", invited_at: now, updated_at: now }).eq("membership_id", r.membership_id);
    }
  }
  return { payers, noContact, messageIds: ids };
}

/** Nightly: reminders 3 and 7 days after the invite, then a front-desk call task at day 10. */
export async function switchReminders() {
  const admin = supabaseAdmin();
  const { data: rows } = await admin.from("billing_switch").select("gym_id, membership_id, payer_id, token, invited_at, reminders").eq("status", "invited").not("invited_at", "is", null);
  const now = Date.now();
  const due = new Map<string, { gym: string; ids: string[]; step: number; token: string }>();
  for (const r of rows ?? []) {
    const days = (now - new Date(r.invited_at!).getTime()) / 86_400_000;
    const step = r.reminders as number;
    const next = step === 0 && days >= 3 ? 1 : step === 1 && days >= 7 ? 2 : step === 2 && days >= 10 ? 3 : 0;
    if (!next) continue;
    const k = `${r.payer_id}|${next}`;
    const cur = due.get(k) ?? { gym: r.gym_id as string, ids: [] as string[], step: next, token: r.token as string };
    cur.ids.push(r.membership_id); due.set(k, cur);
  }
  let reminders = 0, tasks = 0;
  for (const [k, d] of due) {
    if (d.step < 3) { const res = await inviteSwitch(d.gym, { membershipIds: d.ids, actor: null, reminder: true }); reminders += res.payers; }
    else {
      const payerId = k.split("|")[0];
      await admin.from("activities").insert({ gym_id: d.gym, person_id: payerId, kind: "task", body: `Hasn't added their card for the move from Kilo (2 reminders sent). Call, or take the card at the desk: ${siteUrl()}/switch/${d.token}?desk=1`, due_at: new Date().toISOString() });
      await admin.from("billing_switch").update({ reminders: 3, last_reminder_at: new Date().toISOString() }).in("membership_id", d.ids);
      tasks++;
    }
  }
  return { reminders, tasks };
}

// ---------------------------------------------------------------------------
// Cards copied from Kilo's Stripe account (Stripe "Copy customers")
// ---------------------------------------------------------------------------

/**
 * Matches people still waiting to switch with Stripe customers that already have a card (copied
 * from Kilo's Stripe account, or the same account), by email, then phone, then exact name.
 * Schedules up to `limit` payers per run so it fits in one request; run again for the rest.
 */
export async function matchCopiedCards(gymId: string, o: { limit?: number; notify?: boolean; actor: string | null }) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: rows } = await admin.from("billing_switch").select("membership_id, payer_id").eq("gym_id", gymId).in("status", OPEN);
  const payerIds = [...new Set((rows ?? []).map((r) => r.payer_id))];
  if (!payerIds.length) return { scheduled: 0, matchedPayers: 0, unmatched: [] as string[], remaining: 0, failed: 0 };
  const { data: people } = await admin.from("people").select("id, first_name, last_name, email, phone, stripe_customer_id").in("id", payerIds);

  type C = { id: string; email: string | null; phone: string | null; name: string | null };
  const custs: C[] = [];
  for await (const c of stripe.customers.list({ limit: 100 }, await gymOpts(gymId))) {
    custs.push({ id: c.id, email: c.email?.toLowerCase() ?? null, phone: c.phone?.replace(/\D/g, "").slice(-10) ?? null, name: c.name?.toLowerCase().trim() ?? null });
    if (custs.length >= 10_000) break;
  }
  const index = (f: (c: C) => string | null) => {
    const m = new Map<string, C[]>();
    for (const c of custs) { const k = f(c); if (k) m.set(k, [...(m.get(k) ?? []), c]); }
    return m;
  };
  const byId = new Map(custs.map((c) => [c.id, c]));
  const byEmail = index((c) => c.email), byPhone = index((c) => c.phone), byName = index((c) => c.name);
  const { data: linked } = await admin.from("people").select("id, stripe_customer_id").eq("gym_id", gymId).not("stripe_customer_id", "is", null);
  const takenBy = new Map((linked ?? []).map((x) => [x.stripe_customer_id as string, x.id as string]));

  const limit = o.limit ?? 40;
  let scheduled = 0, matchedPayers = 0, failed = 0, handled = 0;
  const unmatched: string[] = [];
  for (const p of people ?? []) {
    if (handled >= limit) break;
    const name = `${p.first_name} ${p.last_name}`.trim();
    // A card linked to someone else here is never used, and phone or name only count when exactly one
    // Stripe customer has them (two "Chris Lee"s means we can't tell, so they get a link instead).
    const free = (list: C[]) => list.filter((c) => !takenBy.has(c.id) || takenBy.get(c.id) === p.id);
    const unique = (list: C[]) => (list.length === 1 ? free(list) : []);
    const candidates = [
      p.stripe_customer_id ? free([byId.get(p.stripe_customer_id)].filter(Boolean) as C[]) : [],
      p.email ? free(byEmail.get(p.email.toLowerCase()) ?? []) : [],
      p.phone ? unique(byPhone.get(p.phone.replace(/\D/g, "").slice(-10)) ?? []) : [],
      unique(byName.get(name.toLowerCase()) ?? []),
    ];
    let pm: string | null = null, cust: C | null = null;
    for (const list of candidates) {
      for (const c of list) {
        const pms = await stripe.customers.listPaymentMethods(c.id, { limit: 1 }, await gymOpts(gymId));
        if (pms.data[0]) { pm = pms.data[0].id; cust = c; break; }
      }
      if (pm) break;
    }
    if (!pm || !cust) { unmatched.push(name); continue; }
    handled++;
    if (p.stripe_customer_id !== cust.id) await admin.from("people").update({ stripe_customer_id: cust.id }).eq("id", p.id);
    matchedPayers++;
    const mine = (rows ?? []).filter((r) => r.payer_id === p.id);
    const done: Line[] = [];
    for (const r of mine) {
      const res = await scheduleSwitch(r.membership_id, { paymentMethod: pm, method: "copied" });
      if (res.ok) scheduled++; else failed++;
    }
    if (o.notify && p.email) {
      const { info, lines } = await payerLines(admin, gymId, p.id, ["scheduled"]);
      done.push(...lines.filter((l) => mine.some((r) => r.membership_id === l.membershipId)));
      if (done.length) {
        const many = done.length > 1;
        const body = `Hi {first_name},\n\n${info.name} is moving to our own app for booking and billing. Nothing changes for you:\n\n${done.map((l) => `• ${lineText(l, many)}`).join("\n")}\n\nYour payments will use the card you already have on file, from the new app instead of Kilo, starting on your normal date. You won't be charged twice for the same month.\n\nQuestions? Just reply to this email or ask us at the front desk.`;
        await queue(admin, gymId, p.id, "email", `Your ${info.name} billing is moving to our new app`, body, o.actor);
      }
    }
  }
  const { count } = await admin.from("billing_switch").select("membership_id", { count: "exact", head: true }).eq("gym_id", gymId).in("status", OPEN);
  return { scheduled, matchedPayers, unmatched, failed, remaining: Math.max(0, (count ?? 0) - unmatched.length) };
}

/** Progress for the Moving payments page. */
export async function switchProgress(gymId: string) {
  const admin = supabaseAdmin();
  const info = await gymInfo(admin, gymId);
  const { data } = await admin.from("billing_switch")
    .select("membership_id, payer_id, token, status, method, invited_at, reminders, card_saved_at, first_charge_date, error, memberships(person_id, price_cents, next_bill_date, frozen_until, plans(name, price_cents, interval), people!memberships_person_id_fkey(first_name, last_name))")
    .eq("gym_id", gymId);
  const rows = (data ?? []).map((r) => {
    const m = r.memberships as unknown as { person_id: string; price_cents: number | null; next_bill_date: string | null; frozen_until: string | null; plans: { name: string; price_cents: number; interval: string | null }; people: { first_name: string; last_name: string } };
    const cents = m.price_cents ?? m.plans.price_cents;
    const monthly = Math.round(cents * (m.plans.interval === "week" ? 52 / 12 : m.plans.interval === "year" ? 1 / 12 : 1));
    return {
      membershipId: r.membership_id, personId: m.person_id, name: `${m.people.first_name} ${m.people.last_name}`.trim(), plan: m.plans.name,
      cents, interval: m.plans.interval, monthly, kiloNext: m.next_bill_date, token: r.token as string,
      first: (r.first_charge_date as string | null) ?? firstChargeDate(m.next_bill_date, m.plans.interval, earliestCharge(info.today, info.switchDate, m.frozen_until)),
      status: r.status as SwitchStatus, method: r.method as string | null, invitedAt: r.invited_at as string | null, reminders: r.reminders as number, error: r.error as string | null,
    };
  }).sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name));
  const count = (s: SwitchStatus) => rows.filter((r) => r.status === s).length;
  const live = rows.filter((r) => r.status !== "skipped");
  return {
    switchDate: info.switchDate, today: info.today, rows,
    total: live.length, scheduled: count("scheduled"), invited: count("invited"), waiting: count("waiting"), failed: count("failed"), skipped: count("skipped"),
    monthlyTotal: live.reduce((s, r) => s + r.monthly, 0), monthlyScheduled: live.filter((r) => r.status === "scheduled").reduce((s, r) => s + r.monthly, 0),
  };
}

// ---------------------------------------------------------------------------
// The $1 live test charge (refunded straight away, never counted as revenue)
// ---------------------------------------------------------------------------

export async function startTestCharge(gymId: string, email: string | null) {
  const stripe = requireStripe();
  const back = `${siteUrl()}/admin/settings/go-live`;
  const session = await stripe.checkout.sessions.create({
    mode: "payment", customer_email: email ?? undefined, customer_creation: "if_required",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 100, product_data: { name: "Go-live test charge (refunded right away)" } } }],
    metadata: { kind: "golive_test", gym_id: gymId }, payment_intent_data: { metadata: { kind: "golive_test", gym_id: gymId } },
    success_url: `${back}?test=1&session_id={CHECKOUT_SESSION_ID}`, cancel_url: `${back}?test=cancelled`,
  }, await gymOpts(gymId));
  return session.url!;
}

export async function finishTestCharge(session: Stripe.Checkout.Session) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const gymId = session.metadata?.gym_id;
  if (!gymId || session.payment_status !== "paid" || !session.payment_intent) return { ok: false };
  assertGym(gymId);
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent.id;
  const refund = await stripe.refunds.create({ payment_intent: pi, reason: "requested_by_customer", metadata: { kind: "golive_test" } }, { idempotencyKey: `golive-refund-${pi}` });
  await admin.from("golive_items").upsert({
    gym_id: gymId, key: "test_charge", done_at: session.livemode ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    detail: { payment_intent: pi, refund: refund.id, refund_status: refund.status, livemode: session.livemode, cents: 100, at: new Date().toISOString() },
  });
  return { ok: true, livemode: session.livemode, refund: refund.status };
}
