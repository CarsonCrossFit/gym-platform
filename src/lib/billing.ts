import "server-only";
import { randomBytes } from "crypto";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabase/server";
import { sendEmail } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import { siteUrl } from "@/lib/site";
import { money, fmtDate } from "@/lib/utils";
import { zonedTime } from "@/lib/time";
import {
  getStripe, requireStripe, gymOpts, ensureCustomer, priceFor, BillingError, unix, isoDate, stripeMode, withGymStripe, platformFee, platformFeePercent, assertGym,
} from "@/lib/stripe";
import {
  dueDunningSteps, daysBetween, checkFreeze, freezeAllowance, type FreezeAllowance, addDays, nextBillDate, personStatusFrom, isRecurring,
} from "@/lib/billing-rules";

type Admin = ReturnType<typeof supabaseAdmin>;

export type MembershipRow = {
  id: string; gym_id: string; person_id: string; plan_id: string | null; status: string; billing: string;
  price_cents: number | null; payer_person_id: string | null; stripe_subscription_id: string | null;
  start_date: string | null; end_date: string | null; next_bill_date: string | null; classes_remaining: number | null;
  frozen_until: string | null; dunning_started_at: string | null; dunning_step: number; booking_locked: boolean;
  update_card_token: string | null; cancel_effective_date: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

async function gymRules(admin: Admin, gymId: string) {
  const { data } = await admin.from("gym_settings").select("rules, brand, contact").eq("gym_id", gymId).single();
  const { data: g } = await admin.from("gyms").select("name").eq("id", gymId).single();
  return {
    rules: (data?.rules ?? {}) as Record<string, number | boolean | string>,
    gymName: (data?.brand?.name as string) || g?.name || "Your gym",
    contactEmail: (data?.contact?.email as string) || null,
  };
}

export async function logBillingEvent(admin: Admin, e: { gym_id: string; person_id?: string | null; membership_id?: string | null; kind: string; detail?: object; actor?: string | null }) {
  await admin.from("billing_events").insert({ ...e, detail: e.detail ?? {} });
  if (e.kind === "joined" && e.person_id) await admin.from("people").update({ joined_on: today() }).eq("id", e.person_id).is("joined_on", null);
}

/** Keeps people.status in step with their memberships. */
export async function syncPersonStatus(admin: Admin, personId: string) {
  const { data: p } = await admin.from("people").select("status").eq("id", personId).single();
  const { data: ms } = await admin.from("memberships").select("status").eq("person_id", personId);
  if (!p || !ms?.length) return;
  const next = personStatusFrom(ms.map((m) => m.status), p.status);
  if (next !== p.status) await admin.from("people").update({ status: next }).eq("id", personId);
}

async function getMembership(admin: Admin, id: string) {
  const { data } = await admin.from("memberships").select("*").eq("id", id).single<MembershipRow>();
  if (!data) throw new BillingError("Membership not found.");
  return data;
}

function payerOf(m: Pick<MembershipRow, "payer_person_id" | "person_id">) {
  return m.payer_person_id ?? m.person_id;
}

/** Who pays for this person: the household payer if they're a child, otherwise themselves. */
export async function defaultPayer(admin: Admin, personId: string) {
  const { data: p } = await admin.from("people").select("household_id, household_role").eq("id", personId).single();
  if (p?.household_id && p.household_role === "child") {
    const { data: h } = await admin.from("households").select("payer_person_id").eq("id", p.household_id).single();
    if (h?.payer_person_id) return h.payer_person_id as string;
  }
  return personId;
}

// ---------------------------------------------------------------------------
// Checkout (online join, or "new card" at the front desk)
// ---------------------------------------------------------------------------

export async function createMembershipCheckout(o: {
  personId: string; planId: string; source: "online" | "front_desk"; successPath: string; cancelPath: string; actor?: string | null;
}) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: plan } = await admin.from("plans").select("*").eq("id", o.planId).single();
  if (!plan || !plan.is_active) throw new BillingError("That plan isn't available.");
  const payerId = await defaultPayer(admin, o.personId);
  const { customerId } = await ensureCustomer(payerId);
  const price = await priceFor(plan.id);
  const recurring = isRecurring(plan.interval);

  // Sibling discount: another child in the household already on this plan.
  const sib = await siblingPct(admin, o.personId, plan);
  const coupon = sib ? await siblingCoupon(plan.gym_id, sib) : undefined;

  const { data: m, error } = await admin.from("memberships").insert({
    gym_id: plan.gym_id, person_id: o.personId, plan_id: plan.id, status: "pending", billing: "stripe",
    price_cents: plan.price_cents, payer_person_id: payerId === o.personId ? null : payerId, source: o.source,
  }).select("id").single();
  if (error || !m) throw new BillingError(error?.message ?? "Couldn't start the membership.");

  const meta = { gym_id: plan.gym_id, person_id: o.personId, plan_id: plan.id, membership_id: m.id, kind: "membership" };
  const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = [{ price, quantity: 1 }];
  if (plan.signup_fee_cents > 0) {
    line_items.push({ quantity: 1, price_data: { currency: "usd", unit_amount: plan.signup_fee_cents, product_data: { name: "Sign-up fee" } } });
  }
  const base: Stripe.Checkout.SessionCreateParams = {
    mode: recurring ? "subscription" : "payment",
    customer: customerId,
    client_reference_id: m.id,
    line_items,
    metadata: meta,
    success_url: `${siteUrl()}${o.successPath}${o.successPath.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}${o.cancelPath}`,
    ...(coupon ? { discounts: [{ coupon }] } : { allow_promotion_codes: true }),
    ...(recurring
      ? { subscription_data: { metadata: meta, ...(await platformFeePercent(plan.gym_id)) } }
      : { payment_intent_data: { metadata: meta, setup_future_usage: "off_session" as const, ...(await platformFee(plan.gym_id, plan.price_cents + (plan.signup_fee_cents || 0))) } }),
  };
  // Payment methods (card, bank debit/ACH, Apple Pay...) come from the Stripe dashboard settings.
  const session = await stripe.checkout.sessions.create(base, await gymOpts(plan.gym_id));
  await admin.from("memberships").update({ stripe_checkout_id: session.id }).eq("id", m.id);
  return { url: session.url!, membershipId: m.id };
}

/** Called from the webhook and the success page; safe to run twice. */
export async function completeCheckout(sessionId: string) {
  const stripe = requireStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.status !== "complete") return { done: false as const };
  if (session.metadata?.kind === "update_card") {
    await finishUpdateCard(session);
    return { done: true as const, kind: "update_card" as const };
  }
  if (session.metadata?.kind === "switch" || session.metadata?.kind === "golive_test") {
    const sw = await import("@/lib/billing-switch");
    if (session.metadata.kind === "switch") await sw.finishSwitchCheckout(session);
    else await sw.finishTestCharge(session);
    return { done: true as const, kind: session.metadata.kind as "switch" | "golive_test" };
  }
  const membershipId = session.metadata?.membership_id;
  if (!membershipId) return { done: false as const };
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  assertGym(m.gym_id);
  if (m.status !== "pending") return { done: true as const, kind: "membership" as const, membershipId };
  const { data: plan } = await admin.from("plans").select("*").eq("id", m.plan_id).single();

  if (session.mode === "subscription" && session.subscription) {
    const sub = await stripe.subscriptions.retrieve(session.subscription as string);
    const end = unix(sub.items.data[0]?.current_period_end);
    await admin.from("memberships").update({
      stripe_subscription_id: sub.id, status: sub.status === "active" || sub.status === "trialing" ? "active" : "past_due",
      start_date: today(), next_bill_date: isoDate(end),
    }).eq("id", m.id).eq("status", "pending");
  } else {
    const credits = plan?.pack_size ?? (plan && ["drop_in", "intro", "trial"].includes(plan.kind) ? 1 : null);
    await admin.from("memberships").update({
      status: "active", start_date: today(), classes_remaining: credits,
      end_date: plan?.pack_expires_days ? addDays(today(), plan.pack_expires_days) : null, next_bill_date: null,
    }).eq("id", m.id).eq("status", "pending");
    if (session.payment_intent) await recordPaymentIntent(session.payment_intent as string, { membershipId: m.id });
  }
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "joined", detail: { plan: plan?.name, source: session.metadata?.kind } });
  await syncPersonStatus(admin, m.person_id);
  await admin.from("leads").update({ stage: "won" }).eq("person_id", m.person_id).neq("stage", "won");
  return { done: true as const, kind: "membership" as const, membershipId: m.id };
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/** Records (or updates) one payment from a Stripe PaymentIntent. */
export async function recordPaymentIntent(piId: string, ctx: { membershipId?: string | null; invoiceId?: string | null; description?: string; recordedBy?: string | null } = {}) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const pi = await stripe.paymentIntents.retrieve(piId, { expand: ["latest_charge.balance_transaction"] });
  const charge = pi.latest_charge as Stripe.Charge | null;
  const meta = pi.metadata ?? {};
  const membershipId = ctx.membershipId ?? meta.membership_id ?? null;
  let personId = meta.person_id ?? null;
  let gymId = meta.gym_id ?? null;
  if (membershipId) {
    const { data: m } = await admin.from("memberships").select("gym_id, person_id, payer_person_id").eq("id", membershipId).single();
    if (m) { gymId = m.gym_id; personId = m.payer_person_id ?? m.person_id; }
  }
  if (!gymId && pi.customer) {
    const { data: p } = await admin.from("people").select("id, gym_id").eq("stripe_customer_id", pi.customer as string).maybeSingle();
    if (p) { gymId = p.gym_id; personId = personId ?? p.id; }
  }
  if (!gymId) return null;
  assertGym(gymId);
  const status = pi.status === "succeeded"
    ? (charge?.amount_refunded ? (charge.amount_refunded >= charge.amount ? "refunded" : "partially_refunded") : "succeeded")
    : pi.status === "processing" ? "pending" : "failed";
  const method = charge?.payment_method_details?.type === "us_bank_account" ? "ach" : "card";
  const row = {
    gym_id: gymId, person_id: personId, membership_id: membershipId, amount_cents: pi.amount_received || pi.amount,
    refunded_cents: charge?.amount_refunded ?? 0, status, method,
    description: ctx.description ?? pi.description ?? meta.description ?? null,
    receipt_url: charge?.receipt_url ?? null, stripe_payment_intent_id: pi.id, stripe_invoice_id: ctx.invoiceId ?? null,
    stripe_charge_id: charge?.id ?? null, recorded_by: ctx.recordedBy ?? null,
    failure_message: pi.last_payment_error?.message ?? null,
    // Stripe's processing fee, for the accounting export (Reports > Accounting)
    fee_cents: typeof charge?.balance_transaction === "object" && charge.balance_transaction ? charge.balance_transaction.fee : null,
  };
  const { data } = await admin.from("payments").upsert(row, { onConflict: "stripe_payment_intent_id" }).select("id").single();
  return data?.id ?? null;
}

function invoiceSubscriptionId(inv: Stripe.Invoice) {
  const s = inv.parent?.subscription_details?.subscription;
  return typeof s === "string" ? s : s?.id ?? null;
}

async function membershipForInvoice(admin: Admin, inv: Stripe.Invoice) {
  const subId = invoiceSubscriptionId(inv);
  if (!subId) return null;
  const { data } = await admin.from("memberships").select("*").eq("stripe_subscription_id", subId).maybeSingle<MembershipRow>();
  if (data) return data;
  const mid = inv.parent?.subscription_details?.metadata?.membership_id;
  if (!mid) return null;
  const { data: m } = await admin.from("memberships").select("*").eq("id", mid).maybeSingle<MembershipRow>();
  if (m) assertGym(m.gym_id);
  if (m && !m.stripe_subscription_id) await admin.from("memberships").update({ stripe_subscription_id: subId }).eq("id", m.id);
  return m;
}

export async function syncInvoice(inv: Stripe.Invoice) {
  const admin = supabaseAdmin();
  const m = await membershipForInvoice(admin, inv);
  let gymId = m?.gym_id ?? null, personId = m ? payerOf(m) : null;
  if (!gymId && inv.customer) {
    const { data: p } = await admin.from("people").select("id, gym_id").eq("stripe_customer_id", inv.customer as string).maybeSingle();
    if (p) { gymId = p.gym_id; personId = p.id; }
  }
  if (!gymId) return { m: null, gymId: null };
  assertGym(gymId);
  const line = inv.lines?.data?.[0];
  await admin.from("invoices").upsert({
    gym_id: gymId, person_id: personId, membership_id: m?.id ?? null, stripe_invoice_id: inv.id!, number: inv.number,
    status: inv.status ?? "draft", amount_due_cents: inv.amount_due, amount_paid_cents: inv.amount_paid,
    hosted_url: inv.hosted_invoice_url ?? null, pdf_url: inv.invoice_pdf ?? null,
    period_start: line?.period ? unix(line.period.start)?.toISOString() : null,
    period_end: line?.period ? unix(line.period.end)?.toISOString() : null,
    attempt_count: inv.attempt_count, next_attempt_at: unix(inv.next_payment_attempt)?.toISOString() ?? null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "stripe_invoice_id" });
  return { m, gymId };
}

export async function onInvoicePaid(inv: Stripe.Invoice) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { m } = await syncInvoice(inv);
  if (inv.amount_paid > 0) {
    const pays = await stripe.invoicePayments.list({ invoice: inv.id!, limit: 5 });
    for (const p of pays.data) {
      const pi = p.payment?.payment_intent;
      if (pi && p.status === "paid") await recordPaymentIntent(typeof pi === "string" ? pi : pi.id, { membershipId: m?.id, invoiceId: inv.id, description: inv.lines?.data?.[0]?.description ?? undefined });
    }
  }
  if (!m) return;
  const end = inv.lines?.data?.find((l) => l.period)?.period?.end;
  const patch: Record<string, unknown> = {};
  if (end && inv.billing_reason !== "manual") patch.next_bill_date = isoDate(unix(end));
  if (m.status === "past_due") {
    Object.assign(patch, { status: "active", dunning_started_at: null, dunning_step: 0, booking_locked: false, update_card_token: null });
    await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "payment_recovered", detail: { amount: inv.amount_paid } });
  }
  if (Object.keys(patch).length) await admin.from("memberships").update(patch).eq("id", m.id);
  await syncPersonStatus(admin, m.person_id);
}

export async function onInvoiceFailed(inv: Stripe.Invoice) {
  const admin = supabaseAdmin();
  const { m, gymId } = await syncInvoice(inv);
  if (!gymId) return;
  const failure = inv.last_finalization_error?.message ?? "The card was declined.";
  const { data: existing } = await admin.from("payments").select("id").eq("stripe_invoice_id", inv.id!).eq("status", "failed").maybeSingle();
  if (existing) await admin.from("payments").update({ failure_message: failure }).eq("id", existing.id);
  else await admin.from("payments").insert({
    gym_id: gymId, person_id: m ? payerOf(m) : null, membership_id: m?.id ?? null, amount_cents: inv.amount_due,
    status: "failed", method: "card", description: inv.lines?.data?.[0]?.description ?? "Membership", failure_message: failure, stripe_invoice_id: inv.id,
  });
  if (!m) return;
  if (m.status !== "past_due" || !m.dunning_started_at) await startDunning(admin, m);
  await runDunning(m.id);
}

// ---------------------------------------------------------------------------
// Failed payments (dunning)
// ---------------------------------------------------------------------------

async function startDunning(admin: Admin, m: MembershipRow) {
  const token = randomBytes(24).toString("base64url");
  await admin.from("memberships").update({
    status: "past_due", dunning_started_at: new Date().toISOString(), dunning_step: 0, update_card_token: token,
  }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "payment_failed" });
  await syncPersonStatus(admin, m.person_id);
  return token;
}

export function updateCardUrl(token: string) {
  return `${siteUrl()}/billing/update/${token}`;
}

/** Runs any dunning steps that are due for one membership. */
export async function runDunning(membershipId: string, now = new Date()) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  if (m.status !== "past_due" || !m.dunning_started_at) return [];
  const { rules, gymName } = await gymRules(admin, m.gym_id);
  const days = daysBetween(new Date(m.dunning_started_at), now);
  const steps = dueDunningSteps(days, m.dunning_step, rules);
  if (!steps.length) return [];
  const { data: payer } = await admin.from("people").select("first_name, email, phone, sms_opt_in").eq("id", payerOf(m)).single();
  let token = m.update_card_token;
  if (!token) {
    token = randomBytes(24).toString("base64url");
    await admin.from("memberships").update({ update_card_token: token }).eq("id", m.id);
  }
  const link = updateCardUrl(token);
  const amount = m.price_cents ? money(m.price_cents) : "your membership";
  const done: string[] = [];
  for (const s of steps) {
    for (const a of s.actions) {
      if (a === "notify_failed" || a === "reminder") {
        const first = a === "notify_failed";
        const subject = first ? `Your payment to ${gymName} didn't go through` : `Reminder: please update your card for ${gymName}`;
        const html = `<p>Hi ${payer?.first_name ?? "there"},</p><p>${first ? `We couldn't charge ${amount} for your membership.` : `Your payment of ${amount} is still outstanding.`} It only takes a minute to fix:</p><p><a href="${link}" style="display:inline-block;padding:12px 18px;background:#111;color:#fff;border-radius:10px;text-decoration:none;font-weight:600">Update my card</a></p><p>Questions? Just reply to this email.</p>`;
        const emailed = payer?.email ? await sendEmail(payer.email, subject, html, m.gym_id) : false;
        const texted = await sendSms(m.gym_id, payer?.phone, `${gymName}: ${first ? "your membership payment didn't go through" : "reminder, your payment is still due"}. Update your card here: ${link} Reply STOP to opt out.`, !!payer?.sms_opt_in);
        await admin.from("activities").insert({ gym_id: m.gym_id, person_id: m.person_id, kind: "system", body: `${s.label}. Email ${emailed ? "sent" : "not sent (email not connected)"}, text ${texted ? "sent" : "not sent"}.` });
      } else if (a === "desk_task") {
        await admin.from("activities").insert({ gym_id: m.gym_id, person_id: m.person_id, kind: "task", body: `Call about failed payment (${amount}). Offer the update-card link.`, due_at: now.toISOString() });
      } else if (a === "lock_booking") {
        await admin.from("memberships").update({ booking_locked: true }).eq("id", m.id);
      } else if (a === "cancel") {
        await cancelMembership(m.id, { when: "now", reason: "Unpaid balance", comment: "Cancelled automatically after failed payments.", actor: null, notify: false });
      }
      done.push(a);
    }
    await admin.from("memberships").update({ dunning_step: s.step }).eq("id", m.id).eq("status", s.actions.includes("cancel") ? "cancelled" : "past_due");
    await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "dunning_step", detail: { step: s.step, label: s.label } });
  }
  return steps.map((s) => s.label);
}

/** Test mode only: moves a past-due membership one day further along the dunning ladder. */
export async function simulateDunningDay(membershipId: string) {
  if (stripeMode() === "live") throw new BillingError("Only available in test mode.");
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  if (m.status !== "past_due" || !m.dunning_started_at) {
    await startDunning(admin, m);
    const labels = await runDunning(m.id);
    return { day: 0, labels };
  }
  const started = new Date(new Date(m.dunning_started_at).getTime() - 86_400_000);
  await admin.from("memberships").update({ dunning_started_at: started.toISOString() }).eq("id", m.id);
  const labels = await runDunning(m.id);
  return { day: daysBetween(started, new Date()), labels };
}

// ---------------------------------------------------------------------------
// Update card (secure link, no login needed)
// ---------------------------------------------------------------------------

export async function createUpdateCardSession(o: { personId: string; membershipId?: string | null; returnPath: string }) {
  const stripe = requireStripe();
  const { customerId, person } = await ensureCustomer(o.personId);
  const meta = { kind: "update_card", gym_id: person.gym_id, person_id: o.personId, membership_id: o.membershipId ?? "" };
  const base: Stripe.Checkout.SessionCreateParams = {
    mode: "setup", customer: customerId, currency: "usd", metadata: meta, setup_intent_data: { metadata: meta },
    success_url: `${siteUrl()}${o.returnPath}${o.returnPath.includes("?") ? "&" : "?"}updated=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}${o.returnPath}`,
  };
  return (await stripe.checkout.sessions.create(base, await gymOpts(person.gym_id))).url!;
}

async function finishUpdateCard(session: Stripe.Checkout.Session) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const si = await stripe.setupIntents.retrieve(session.setup_intent as string);
  const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
  const customer = session.customer as string;
  if (!pm || !customer) return;
  await stripe.customers.update(customer, { invoice_settings: { default_payment_method: pm } });
  const { data: payer } = await admin.from("people").select("id, gym_id").eq("stripe_customer_id", customer).maybeSingle();
  if (!payer) return;
  assertGym(payer.gym_id);
  const { data: ms } = await admin.from("memberships").select("id, stripe_subscription_id")
    .or(`person_id.eq.${payer.id},payer_person_id.eq.${payer.id}`).not("stripe_subscription_id", "is", null).in("status", ["active", "past_due", "frozen"]);
  for (const m of ms ?? []) await stripe.subscriptions.update(m.stripe_subscription_id!, { default_payment_method: pm });
  // Try any unpaid invoices right away; invoice.paid then unlocks the member.
  const open = await stripe.invoices.list({ customer, status: "open", limit: 10 });
  for (const inv of open.data) {
    try { await stripe.invoices.pay(inv.id!, { payment_method: pm }); } catch { /* still declined; dunning continues */ }
  }
  await logBillingEvent(admin, { gym_id: payer.gym_id, person_id: payer.id, kind: "card_updated" });
}

// ---------------------------------------------------------------------------
// Subscriptions mirrored from Stripe
// ---------------------------------------------------------------------------

export async function onSubscriptionChanged(sub: Stripe.Subscription) {
  const admin = supabaseAdmin();
  let { data: m } = await admin.from("memberships").select("*").eq("stripe_subscription_id", sub.id).maybeSingle<MembershipRow>();
  if (!m && sub.metadata?.membership_id) {
    ({ data: m } = await admin.from("memberships").select("*").eq("id", sub.metadata.membership_id).maybeSingle<MembershipRow>());
    if (m) assertGym(m.gym_id);
    if (m && m.status !== "pending") await admin.from("memberships").update({ stripe_subscription_id: sub.id }).eq("id", m.id);
  }
  if (!m || m.status === "pending") return; // checkout completion activates pending ones
  assertGym(m.gym_id);
  const item = sub.items.data[0];
  const patch: Record<string, unknown> = { next_bill_date: isoDate(unix(item?.current_period_end)) };
  if (sub.status === "canceled") patch.status = "cancelled";
  else if (sub.pause_collection) patch.status = "frozen";
  else if (sub.status === "past_due" || sub.status === "unpaid") patch.status = "past_due";
  else if (sub.status === "active" || sub.status === "trialing") {
    patch.status = m.status === "past_due" && m.dunning_started_at ? "past_due" : "active";
    if (m.status === "frozen") {
      patch.frozen_until = null;
      await admin.from("freezes").update({ status: "ended" }).eq("membership_id", m.id).eq("status", "active");
    }
  }
  patch.cancel_effective_date = sub.cancel_at_period_end ? isoDate(unix(item?.current_period_end)) : sub.cancel_at ? isoDate(unix(sub.cancel_at)) : patch.status === "cancelled" ? today() : null;
  if (patch.status === "cancelled") patch.end_date = today();
  // Plan changed in Stripe (or by us): follow the price.
  const priceId = item?.price?.id;
  if (priceId) {
    const { data: plan } = await admin.from("plans").select("id, price_cents").eq("gym_id", m.gym_id).eq("stripe_price_id", priceId).maybeSingle();
    if (plan && plan.id !== m.plan_id) { patch.plan_id = plan.id; patch.price_cents = item.price.unit_amount ?? plan.price_cents; }
  }
  await admin.from("memberships").update(patch).eq("id", m.id);
  await syncPersonStatus(admin, m.person_id);
}

// ---------------------------------------------------------------------------
// Freeze, cancel, plan change
// ---------------------------------------------------------------------------

/** Freezes used in the last 12 months (the same count the freeze rule uses) and what's left. */
export async function freezeStatus(membershipIds: string[], rules: Record<string, unknown>) {
  const out = new Map<string, FreezeAllowance>();
  if (!membershipIds.length) return out;
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { data } = await supabaseAdmin().from("freezes").select("membership_id, created_at").in("membership_id", membershipIds).neq("status", "cancelled").gte("created_at", since);
  for (const id of membershipIds) out.set(id, freezeAllowance(rules, (data ?? []).filter((f) => f.membership_id === id).map((f) => f.created_at as string)));
  return out;
}

export async function freezeMembership(o: { membershipId: string; startDate: string; weeks: number; reason?: string; feeCents?: number; actor: string | null; force?: boolean }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  if (!["active", "past_due"].includes(m.status)) throw new BillingError("Only an active membership can be frozen.");
  const { rules } = await gymRules(admin, m.gym_id);
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { count } = await admin.from("freezes").select("id", { count: "exact", head: true }).eq("membership_id", m.id).neq("status", "cancelled").gte("created_at", since);
  const check = checkFreeze(o.weeks, count ?? 0, rules, o.force);
  if (!check.ok) throw new BillingError(check.error);
  const start = o.startDate < today() ? today() : o.startDate;
  const end = addDays(start, o.weeks * 7);
  const fee = o.feeCents ?? Number(rules.freeze_fee_cents ?? 0);
  const { data: f } = await admin.from("freezes").insert({
    gym_id: m.gym_id, membership_id: m.id, person_id: m.person_id, start_date: start, end_date: end,
    reason: o.reason ?? null, fee_cents: fee, status: "scheduled", requested_by: o.actor,
  }).select("id").single();
  if (start <= today()) await startFreeze(f!.id);
  if (fee > 0 && m.billing === "stripe") await chargeOneOff(payerOf(m), fee, "Freeze fee", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "freeze", detail: { start, end, weeks: o.weeks, reason: o.reason, fee }, actor: o.actor });
  return { start, end };
}

/** Turns a scheduled freeze on: billing pauses in Stripe until the end date. */
export async function startFreeze(freezeId: string) {
  const admin = supabaseAdmin();
  const { data: f } = await admin.from("freezes").select("*").eq("id", freezeId).single();
  if (!f || f.status !== "scheduled") return;
  const m = await getMembership(admin, f.membership_id);
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    await stripe.subscriptions.update(m.stripe_subscription_id, {
      pause_collection: { behavior: "void", resumes_at: Math.floor(new Date(`${f.end_date}T12:00:00Z`).getTime() / 1000) },
    }, await gymOpts(m.gym_id));
  }
  await admin.from("freezes").update({ status: "active" }).eq("id", f.id);
  await admin.from("memberships").update({ status: "frozen", frozen_until: f.end_date }).eq("id", m.id);
  await syncPersonStatus(admin, m.person_id);
}

export async function endFreeze(membershipId: string, actor: string | null) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    await stripe.subscriptions.update(m.stripe_subscription_id, { pause_collection: "" }, await gymOpts(m.gym_id));
  }
  await admin.from("freezes").update({ status: "ended", end_date: today() }).eq("membership_id", m.id).eq("status", "active");
  await admin.from("freezes").update({ status: "cancelled" }).eq("membership_id", m.id).eq("status", "scheduled");
  if (m.status === "frozen") await admin.from("memberships").update({ status: "active", frozen_until: null }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "freeze_ended", actor });
  await syncPersonStatus(admin, m.person_id);
}

export async function cancelMembership(membershipId: string, o: { when: "now" | "period_end"; reason: string; comment?: string; actor: string | null; notify?: boolean }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  if (m.status === "cancelled") return { effective: m.end_date ?? today() };
  const stripe = getStripe();
  let effective = today();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    if (o.when === "now") {
      await stripe.subscriptions.cancel(m.stripe_subscription_id, { cancellation_details: { comment: `${o.reason}${o.comment ? `: ${o.comment}` : ""}`.slice(0, 500) } }, await gymOpts(m.gym_id));
    } else {
      const sub = await stripe.subscriptions.update(m.stripe_subscription_id, { cancel_at_period_end: true, cancellation_details: { comment: o.reason } }, await gymOpts(m.gym_id));
      effective = isoDate(unix(sub.items.data[0]?.current_period_end)) ?? today();
    }
  } else if (o.when === "period_end" && m.next_bill_date && m.next_bill_date > today()) {
    effective = m.next_bill_date;
  }
  const now = o.when === "now" || effective <= today();
  await admin.from("memberships").update({
    cancel_reason: o.reason, cancel_comment: o.comment ?? null, cancel_requested_at: new Date().toISOString(), cancel_effective_date: effective,
    ...(now ? { status: "cancelled", end_date: today(), next_bill_date: null, booking_locked: false } : {}),
  }).eq("id", m.id);
  await admin.from("freezes").update({ status: "cancelled" }).eq("membership_id", m.id).eq("status", "scheduled");
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "cancel", detail: { when: o.when, effective, reason: o.reason, comment: o.comment }, actor: o.actor });
  if (o.notify !== false) {
    const { gymName, contactEmail } = await gymRules(admin, m.gym_id);
    const { data: p } = await admin.from("people").select("first_name, last_name").eq("id", m.person_id).single();
    await admin.from("activities").insert({ gym_id: m.gym_id, person_id: m.person_id, kind: "task", body: `Cancelled (${o.reason}${o.comment ? `: ${o.comment}` : ""}). Last day ${fmtDate(effective)}. Reach out?`, due_at: new Date().toISOString() });
    if (contactEmail) await sendEmail(contactEmail, `${p?.first_name} ${p?.last_name} cancelled`, `<p>${p?.first_name} ${p?.last_name} cancelled their ${gymName} membership.</p><p>Reason: ${o.reason}${o.comment ? ` (${o.comment})` : ""}<br/>Last day: ${fmtDate(effective)}</p>`, m.gym_id);
  }
  await syncPersonStatus(admin, m.person_id);
  return { effective };
}

export async function undoCancel(membershipId: string, actor: string | null) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  if (m.status === "cancelled") throw new BillingError("This membership has already ended. Sell a new one instead.");
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) await stripe.subscriptions.update(m.stripe_subscription_id, { cancel_at_period_end: false }, await gymOpts(m.gym_id));
  await admin.from("memberships").update({ cancel_effective_date: null, cancel_requested_at: null, cancel_reason: null, cancel_comment: null }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "cancel_undone", actor });
  // they're staying: the "Cancelled ... Reach out?" follow-up is no longer needed
  await admin.from("activities").update({ done_at: new Date().toISOString() }).eq("person_id", m.person_id).eq("kind", "task").is("done_at", null).like("body", "Cancelled (%");
}

/** Shows what a plan change costs today before anyone confirms it. */
export async function previewPlanChange(membershipId: string, newPlanId: string) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  const { data: plan } = await admin.from("plans").select("*").eq("id", newPlanId).single();
  if (!plan || !plan.is_active) throw new BillingError("That plan isn't available.");
  if (!isRecurring(plan.interval)) throw new BillingError("You can only switch to another recurring plan. Packs are sold separately.");
  if (m.billing !== "stripe" || !m.stripe_subscription_id) {
    return { dueNowCents: 0, newPriceCents: plan.price_cents, nextBillDate: m.next_bill_date, prorationDate: 0, planName: plan.name, note: "No charge today. The new price starts on the next bill date." };
  }
  const stripe = requireStripe();
  const sub = await stripe.subscriptions.retrieve(m.stripe_subscription_id, {}, await gymOpts(m.gym_id));
  const price = await priceFor(plan.id);
  const prorationDate = Math.floor(Date.now() / 1000);
  const inv = await stripe.invoices.createPreview({
    customer: sub.customer as string, subscription: sub.id,
    subscription_details: { items: [{ id: sub.items.data[0].id, price }], proration_behavior: "always_invoice", proration_date: prorationDate },
  }, await gymOpts(m.gym_id));
  return { dueNowCents: Math.max(0, inv.amount_due), creditCents: inv.amount_due < 0 ? -inv.amount_due : 0, newPriceCents: plan.price_cents, nextBillDate: m.next_bill_date, prorationDate, planName: plan.name };
}

export async function changePlan(membershipId: string, newPlanId: string, prorationDate: number, actor: string | null) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, membershipId);
  const { data: plan } = await admin.from("plans").select("*").eq("id", newPlanId).single();
  if (!plan) throw new BillingError("That plan isn't available.");
  if (m.billing === "stripe" && m.stripe_subscription_id) {
    const stripe = requireStripe();
    const sub = await stripe.subscriptions.retrieve(m.stripe_subscription_id, {}, await gymOpts(m.gym_id));
    const price = await priceFor(plan.id);
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: sub.items.data[0].id, price }],
      // prorationDate < 0: start the new plan at the next bill date (no charge or credit now)
      ...(prorationDate < 0 ? { proration_behavior: "none" as const } : { proration_behavior: "always_invoice" as const, proration_date: prorationDate || undefined, payment_behavior: "error_if_incomplete" as const }),
      metadata: { ...sub.metadata, plan_id: plan.id },
    }, await gymOpts(m.gym_id));
  }
  await admin.from("memberships").update({ plan_id: plan.id, price_cents: plan.price_cents }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "plan_change", detail: { to: plan.name, when: prorationDate < 0 ? "next_bill" : "now" }, actor });
}

// ---------------------------------------------------------------------------
// Billing adjustments (front desk / owner): move the bill date, free days, custom price, freeze end, packs, end date
// ---------------------------------------------------------------------------

/** 9:00 AM on a day in the gym's time zone, as Stripe seconds (the same time first charges use). */
async function billMoment(admin: Admin, gymId: string, ymd: string) {
  const { data } = await admin.from("gym_settings").select("contact").eq("gym_id", gymId).single();
  const tz = (data?.contact?.timezone as string) || "America/Los_Angeles";
  return Math.floor(zonedTime(ymd, "09:00", tz).getTime() / 1000);
}
export const moneyStr = (c: number) => money(c);
const isLive = (m: MembershipRow) => ["active", "past_due", "frozen"].includes(m.status);

/**
 * Move the next bill date (e.g. line it up with the 1st, or push it out). Nothing is charged in between;
 * from that date the member is billed every period as usual. In Stripe this is a no-charge gap until the new date.
 */
export async function moveBillDate(o: { membershipId: string; date: string; reason?: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  if (!isLive(m) || !m.next_bill_date) throw new BillingError("Only a monthly (or weekly/yearly) membership has a bill date to move.");
  if (m.status === "frozen") throw new BillingError("End or edit the freeze first; billing restarts when it ends.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || o.date <= today()) throw new BillingError("Pick a date after today.");
  if (o.date > addDays(today(), 400)) throw new BillingError("Pick a date within the next year.");
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    await stripe.subscriptions.update(m.stripe_subscription_id, { trial_end: await billMoment(admin, m.gym_id, o.date), proration_behavior: "none" }, await gymOpts(m.gym_id));
  }
  await admin.from("memberships").update({ next_bill_date: o.date }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "bill_date_moved", detail: { from: m.next_bill_date, to: o.date, reason: o.reason }, actor: o.actor });
  return { from: m.next_bill_date, to: o.date };
}

/** Give free days: a monthly plan's next bill moves later; a pack or fixed-term membership gets a later end date. */
export async function extendMembership(o: { membershipId: string; days: number; reason?: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  const days = Math.round(o.days);
  if (!(days >= 1 && days <= 365)) throw new BillingError("Add between 1 and 365 days.");
  if (m.next_bill_date && isLive(m) && m.status !== "frozen") {
    const to = addDays(m.next_bill_date > today() ? m.next_bill_date : today(), days);
    await moveBillDate({ membershipId: m.id, date: to, reason: o.reason ?? `${days} free days`, actor: o.actor });
    return { kind: "bill" as const, to };
  }
  if (m.end_date) {
    const to = addDays(m.end_date, days);
    const revive = m.status === "expired" && to >= today();
    await admin.from("memberships").update({ end_date: to, ...(revive ? { status: "active" } : {}) }).eq("id", m.id);
    if (revive) await syncPersonStatus(admin, m.person_id);
    await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "extended", detail: { days, end_date: to, reason: o.reason }, actor: o.actor });
    return { kind: "end" as const, to };
  }
  if (m.status === "frozen") throw new BillingError("This membership is frozen. Change the freeze end date instead.");
  throw new BillingError("This membership has no bill date or end date to extend.");
}

/** A member's own price from the next bill on (a deal, a grandfathered rate, staff pricing). The plan stays the same. */
export async function setCustomPrice(o: { membershipId: string; cents: number; reason?: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  if (!isLive(m)) throw new BillingError("Only a current membership can get a new price.");
  if (!(o.cents >= 0 && o.cents <= 1_000_000)) throw new BillingError("Enter a price between $0 and $10,000.");
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    const opts = await gymOpts(m.gym_id);
    const sub = await stripe.subscriptions.retrieve(m.stripe_subscription_id, {}, opts);
    const item = sub.items.data[0];
    const product = typeof item.price.product === "string" ? item.price.product : item.price.product.id;
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, price_data: { currency: item.price.currency || "usd", product, unit_amount: o.cents, recurring: { interval: item.price.recurring?.interval ?? "month", interval_count: item.price.recurring?.interval_count ?? 1 } } }],
      proration_behavior: "none",
    }, opts);
  }
  await admin.from("memberships").update({ price_cents: o.cents }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "price_changed", detail: { from: m.price_cents, to: o.cents, reason: o.reason }, actor: o.actor });
}

/** Change when the current (or upcoming) freeze ends. Billing restarts on the new date. */
export async function editFreeze(o: { membershipId: string; endDate: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  const { data: f } = await admin.from("freezes").select("*").eq("membership_id", m.id).in("status", ["active", "scheduled"]).order("start_date").limit(1).maybeSingle();
  if (!f) throw new BillingError("There's no freeze to change.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.endDate) || o.endDate <= today() || o.endDate <= f.start_date) throw new BillingError("Pick an end date after today and after the freeze starts.");
  if (o.endDate > addDays(f.start_date, 365)) throw new BillingError("A freeze can't run longer than a year.");
  const stripe = getStripe();
  if (f.status === "active" && m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    await stripe.subscriptions.update(m.stripe_subscription_id, { pause_collection: { behavior: "void", resumes_at: Math.floor(new Date(`${o.endDate}T12:00:00Z`).getTime() / 1000) } }, await gymOpts(m.gym_id));
  }
  await admin.from("freezes").update({ end_date: o.endDate }).eq("id", f.id);
  if (f.status === "active") await admin.from("memberships").update({ frozen_until: o.endDate }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "freeze_changed", detail: { from: f.end_date, to: o.endDate }, actor: o.actor });
  return { from: f.end_date as string, to: o.endDate };
}

/** Packs and class passes: add or take away classes and change the expiry date. */
export async function adjustPack(o: { membershipId: string; classesDelta: number; endDate?: string | null; reason?: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  if (m.classes_remaining == null && !m.end_date) throw new BillingError("This isn't a pack or class pass.");
  const left = m.classes_remaining == null ? null : Math.max(0, m.classes_remaining + Math.round(o.classesDelta || 0));
  const end = o.endDate === undefined ? m.end_date : o.endDate;
  if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new BillingError("Pick a valid date.");
  const revive = m.status === "expired" && (!end || end >= today()) && (left == null || left > 0);
  await admin.from("memberships").update({ classes_remaining: left, end_date: end, ...(revive ? { status: "active" } : {}) }).eq("id", m.id);
  if (revive) await syncPersonStatus(admin, m.person_id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: "pack_adjusted", detail: { classes: { from: m.classes_remaining, to: left }, end: { from: m.end_date, to: end }, reason: o.reason }, actor: o.actor });
  return { left, end };
}

/** A last day for a recurring membership (e.g. a 6-month commitment, or moving away). null clears it. */
export async function setEndDate(o: { membershipId: string; date: string | null; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  if (!isLive(m)) throw new BillingError("Only a current membership can get an end date.");
  if (o.date && (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || o.date <= today())) throw new BillingError("Pick a date after today.");
  const stripe = getStripe();
  if (m.billing === "stripe" && m.stripe_subscription_id && stripe) {
    await stripe.subscriptions.update(m.stripe_subscription_id, o.date
      ? { cancel_at: await billMoment(admin, m.gym_id, o.date), proration_behavior: "none" }
      : { cancel_at: "" as unknown as number, cancel_at_period_end: false }, await gymOpts(m.gym_id));
  }
  await admin.from("memberships").update(o.date
    ? { cancel_effective_date: o.date, cancel_reason: m.cancel_effective_date ? undefined : "Set end date" }
    : { cancel_effective_date: null, cancel_reason: null, cancel_requested_at: null }).eq("id", m.id);
  await logBillingEvent(admin, { gym_id: m.gym_id, person_id: m.person_id, membership_id: m.id, kind: o.date ? "end_date_set" : "end_date_cleared", detail: { date: o.date }, actor: o.actor });
}

// ---------------------------------------------------------------------------
// Front desk sales, one-off charges, refunds, credit
// ---------------------------------------------------------------------------

async function defaultPaymentMethod(customerId: string, opts: Stripe.RequestOptions) {
  const stripe = requireStripe();
  const c = await stripe.customers.retrieve(customerId, {}, opts);
  if (!("deleted" in c) || !c.deleted) {
    const pm = (c as Stripe.Customer).invoice_settings?.default_payment_method;
    if (pm) return typeof pm === "string" ? pm : pm.id;
  }
  const list = await stripe.customers.listPaymentMethods(customerId, { limit: 1 }, opts);
  return list.data[0]?.id ?? null;
}

/** Describes the card on file, e.g. "Visa ending 4242", or null. */
export async function cardOnFile(personId: string) {
  const stripe = getStripe();
  if (!stripe) return null;
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("gym_id, stripe_customer_id").eq("id", personId).single();
  if (!p?.stripe_customer_id) return null;
  try {
    const opts = await gymOpts(p.gym_id);
    const pmId = await defaultPaymentMethod(p.stripe_customer_id, opts);
    if (!pmId) return null;
    const pm = await stripe.paymentMethods.retrieve(pmId, {}, opts);
    if (pm.card) return `${pm.card.brand[0].toUpperCase()}${pm.card.brand.slice(1)} ending ${pm.card.last4}`;
    if (pm.us_bank_account) return `Bank account ending ${pm.us_bank_account.last4}`;
    return "Saved payment method";
  } catch { return null; }
}

/** Charges a saved card right now (freeze fees, drop-ins, packs at the desk). */
export async function chargeOneOff(payerId: string, cents: number, description: string, membershipId: string | null, actor: string | null = null) {
  const stripe = requireStripe();
  const { customerId, person } = await ensureCustomer(payerId);
  const opts = await gymOpts(person.gym_id);
  const pm = await defaultPaymentMethod(customerId, opts);
  if (!pm) throw new BillingError("No card on file. Use \"New card\" instead.");
  const pi = await stripe.paymentIntents.create({
    amount: cents, currency: "usd", customer: customerId, payment_method: pm, off_session: true, confirm: true, description,
    metadata: { gym_id: person.gym_id, person_id: payerId, membership_id: membershipId ?? "", kind: "one_off", description },
    ...(await platformFee(person.gym_id, cents)),
  }, opts);
  await withGymStripe(person.gym_id, () => recordPaymentIntent(pi.id, { membershipId, description, recordedBy: actor }));
  return pi;
}

/** Sibling discount %: the plan has one and a brother or sister in the household is already on it. */
export async function siblingPct(admin: Admin, personId: string, plan: { id: string; sibling_discount_pct: number | null }) {
  if (!plan.sibling_discount_pct || plan.sibling_discount_pct <= 0) return 0;
  const { data: me } = await admin.from("people").select("household_id").eq("id", personId).single();
  if (!me?.household_id) return 0;
  const { data: sibs } = await admin.from("people").select("id").eq("household_id", me.household_id).neq("id", personId);
  const ids = (sibs ?? []).map((x) => x.id);
  if (!ids.length) return 0;
  const { count } = await admin.from("memberships").select("id", { count: "exact", head: true }).in("person_id", ids).in("status", ["active", "frozen", "past_due"]).eq("plan_id", plan.id);
  return count ? plan.sibling_discount_pct : 0;
}
async function siblingCoupon(gymId: string, pct: number) {
  const stripe = requireStripe();
  const c = await stripe.coupons.create({ percent_off: pct, duration: "forever", name: `Sibling discount ${pct}%`, metadata: { gym_id: gymId } }, await gymOpts(gymId));
  return c.id;
}
const discounted = (cents: number, pct: number) => Math.round(cents * (100 - pct) / 100);

export type SaleMethod = "card_on_file" | "new_card" | "cash" | "check" | "comp";

export async function sellPlan(o: { personId: string; planId: string; method: SaleMethod; actor: string | null; returnPath: string }) {
  const admin = supabaseAdmin();
  const { data: plan } = await admin.from("plans").select("*").eq("id", o.planId).single();
  if (!plan || !plan.is_active) throw new BillingError("That plan isn't available.");
  const recurring = isRecurring(plan.interval);
  const credits = plan.pack_size ?? (["drop_in", "intro", "trial"].includes(plan.kind) ? 1 : null);
  const payerId = await defaultPayer(admin, o.personId);
  const sib = o.method === "comp" ? 0 : await siblingPct(admin, o.personId, plan);
  const price = discounted(plan.price_cents, sib);

  if (o.method === "new_card") {
    const r = await createMembershipCheckout({ personId: o.personId, planId: plan.id, source: "front_desk", successPath: o.returnPath, cancelPath: o.returnPath, actor: o.actor });
    return { checkoutUrl: r.url };
  }

  if (o.method === "card_on_file") {
    const stripe = requireStripe();
    const { customerId } = await ensureCustomer(payerId);
    const opts = await gymOpts(plan.gym_id);
    const pm = await defaultPaymentMethod(customerId, opts);
    if (!pm) throw new BillingError("No card on file. Use \"New card\" instead.");
    const { data: m } = await admin.from("memberships").insert({
      gym_id: plan.gym_id, person_id: o.personId, plan_id: plan.id, status: "pending", billing: "stripe", price_cents: price,
      payer_person_id: payerId === o.personId ? null : payerId, source: "front_desk",
    }).select("id").single();
    const meta = { gym_id: plan.gym_id, person_id: o.personId, plan_id: plan.id, membership_id: m!.id, kind: "membership" };
    try {
      if (recurring) {
        const sub = await stripe.subscriptions.create({
          customer: customerId, items: [{ price: await priceFor(plan.id) }], default_payment_method: pm,
          payment_behavior: "error_if_incomplete", metadata: meta, ...(await platformFeePercent(plan.gym_id)),
          ...(sib ? { discounts: [{ coupon: await siblingCoupon(plan.gym_id, sib) }] } : {}),
          ...(plan.signup_fee_cents > 0 ? { add_invoice_items: [{ price_data: { currency: "usd", unit_amount: plan.signup_fee_cents, product: (await stripe.prices.retrieve(await priceFor(plan.id), {}, opts)).product as string } }] } : {}),
        }, await gymOpts(plan.gym_id));
        await admin.from("memberships").update({
          stripe_subscription_id: sub.id, status: "active", start_date: today(), next_bill_date: isoDate(unix(sub.items.data[0]?.current_period_end)),
        }).eq("id", m!.id);
      } else {
        await chargeOneOff(payerId, price + (plan.signup_fee_cents || 0), plan.name, m!.id, o.actor);
        await admin.from("memberships").update({
          status: "active", start_date: today(), classes_remaining: credits,
          end_date: plan.pack_expires_days ? addDays(today(), plan.pack_expires_days) : null,
        }).eq("id", m!.id);
      }
    } catch (e) {
      await admin.from("memberships").delete().eq("id", m!.id).eq("status", "pending");
      throw e;
    }
    await logBillingEvent(admin, { gym_id: plan.gym_id, person_id: o.personId, membership_id: m!.id, kind: "joined", detail: { plan: plan.name, method: o.method }, actor: o.actor });
    await syncPersonStatus(admin, o.personId);
    return { membershipId: m!.id };
  }

  // Cash, check or comp: recorded here only, nothing in Stripe.
  const { data: m, error } = await admin.from("memberships").insert({
    gym_id: plan.gym_id, person_id: o.personId, plan_id: plan.id, status: "active", billing: o.method === "comp" ? "comp" : "cash",
    price_cents: o.method === "comp" ? 0 : price, payer_person_id: payerId === o.personId ? null : payerId, source: "front_desk",
    start_date: today(), next_bill_date: o.method === "comp" ? null : nextBillDate(today(), plan.interval), classes_remaining: credits,
    end_date: plan.pack_expires_days ? addDays(today(), plan.pack_expires_days) : null,
  }).select("id").single();
  if (error) throw new BillingError(error.message);
  if (o.method !== "comp") {
    await admin.from("payments").insert({
      gym_id: plan.gym_id, person_id: payerId, membership_id: m!.id, amount_cents: price + (plan.signup_fee_cents || 0),
      status: "succeeded", method: o.method, description: sib ? `${plan.name} (${sib}% sibling discount)` : plan.name, recorded_by: o.actor,
    });
  }
  await logBillingEvent(admin, { gym_id: plan.gym_id, person_id: o.personId, membership_id: m!.id, kind: "joined", detail: { plan: plan.name, method: o.method }, actor: o.actor });
  await syncPersonStatus(admin, o.personId);
  return { membershipId: m!.id };
}

/** Records a cash/check payment against a membership billed outside Stripe, and moves its bill date on. */
export async function recordManualPayment(o: { membershipId: string; method: "cash" | "check"; amountCents: number; actor: string | null }) {
  const admin = supabaseAdmin();
  const m = await getMembership(admin, o.membershipId);
  const { data: plan } = await admin.from("plans").select("name, interval").eq("id", m.plan_id).maybeSingle();
  await admin.from("payments").insert({ gym_id: m.gym_id, person_id: payerOf(m), membership_id: m.id, amount_cents: o.amountCents, status: "succeeded", method: o.method, description: plan?.name ?? "Payment", recorded_by: o.actor });
  const from = m.next_bill_date && m.next_bill_date > today() ? m.next_bill_date : today();
  await admin.from("memberships").update({
    next_bill_date: nextBillDate(from, plan?.interval ?? null),
    ...(m.status === "past_due" ? { status: "active", dunning_started_at: null, dunning_step: 0, booking_locked: false, update_card_token: null } : {}),
  }).eq("id", m.id);
  await syncPersonStatus(admin, m.person_id);
}

export async function refundPayment(o: { paymentId: string; amountCents: number; reason: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("payments").select("*").eq("id", o.paymentId).single();
  if (!p) throw new BillingError("Payment not found.");
  const left = p.amount_cents - p.refunded_cents;
  if (o.amountCents < 1 || o.amountCents > left) throw new BillingError(`You can refund up to ${money(left)}.`);
  let refundId: string | null = null;
  if (p.stripe_payment_intent_id) {
    const stripe = requireStripe();
    const r = await stripe.refunds.create({ payment_intent: p.stripe_payment_intent_id, amount: o.amountCents, metadata: { reason: o.reason.slice(0, 400), gym_id: p.gym_id } }, { ...(await gymOpts(p.gym_id)), idempotencyKey: `refund-${p.id}-${p.refunded_cents}-${o.amountCents}` });
    refundId = r.id;
  }
  const refunded = p.refunded_cents + o.amountCents;
  await admin.from("refunds").insert({ gym_id: p.gym_id, payment_id: p.id, person_id: p.person_id, amount_cents: o.amountCents, reason: o.reason, stripe_refund_id: refundId, created_by: o.actor });
  await admin.from("payments").update({ refunded_cents: refunded, status: refunded >= p.amount_cents ? "refunded" : "partially_refunded" }).eq("id", p.id);
  await logBillingEvent(admin, { gym_id: p.gym_id, person_id: p.person_id, membership_id: p.membership_id, kind: "refund", detail: { amount: o.amountCents, reason: o.reason }, actor: o.actor });
}

export async function addAccountCredit(o: { personId: string; amountCents: number; reason: string; actor: string | null }) {
  const admin = supabaseAdmin();
  const { data: person } = await admin.from("people").select("gym_id").eq("id", o.personId).single();
  if (!person) throw new BillingError("Person not found.");
  let txn: string | null = null;
  const stripe = getStripe();
  if (stripe) {
    const opts = await gymOpts(person.gym_id);
    // Negative balance in Stripe = credit applied to the next invoice.
    const credit = (customerId: string) => stripe.customers.createBalanceTransaction(customerId, { amount: -o.amountCents, currency: "usd", description: o.reason.slice(0, 300) }, opts);
    let { customerId } = await ensureCustomer(o.personId);
    let t;
    try { t = await credit(customerId); }
    catch (e) {
      // the saved Stripe customer was deleted (or belongs to an old Stripe account): make a new one and try once more
      if ((e as { code?: string }).code !== "resource_missing") throw e;
      ({ customerId } = await ensureCustomer(o.personId, { fresh: true }));
      t = await credit(customerId);
    }
    txn = t.id;
  }
  await admin.from("account_credits").insert({ gym_id: person.gym_id, person_id: o.personId, amount_cents: o.amountCents, reason: o.reason, stripe_txn_id: txn, created_by: o.actor });
  await logBillingEvent(admin, { gym_id: person.gym_id, person_id: o.personId, kind: "credit", detail: { amount: o.amountCents, reason: o.reason }, actor: o.actor });
}

// ---------------------------------------------------------------------------
// Daily job: start/end freezes, finish period-end cancels, run dunning
// ---------------------------------------------------------------------------

export async function runDailyBilling() {
  const admin = supabaseAdmin();
  const t = today();
  const out = { freezesStarted: 0, freezesEnded: 0, cancelsFinished: 0, dunning: 0, packsExpired: 0 };
  const { data: due } = await admin.from("freezes").select("id").eq("status", "scheduled").lte("start_date", t);
  for (const f of due ?? []) { await startFreeze(f.id); out.freezesStarted++; }
  const { data: ending } = await admin.from("memberships").select("id, billing").eq("status", "frozen").lte("frozen_until", t);
  for (const m of ending ?? []) {
    // Stripe resumes billing itself at resumes_at; we only flip our own status.
    await admin.from("freezes").update({ status: "ended" }).eq("membership_id", m.id).eq("status", "active");
    await admin.from("memberships").update({ status: "active", frozen_until: null }).eq("id", m.id);
    out.freezesEnded++;
  }
  const { data: cancels } = await admin.from("memberships").select("id, person_id").neq("status", "cancelled").neq("billing", "stripe").lte("cancel_effective_date", t);
  for (const m of cancels ?? []) {
    await admin.from("memberships").update({ status: "cancelled", end_date: t, next_bill_date: null }).eq("id", m.id);
    await syncPersonStatus(admin, m.person_id); out.cancelsFinished++;
  }
  const { data: packs } = await admin.from("memberships").select("id, person_id").eq("status", "active").is("next_bill_date", null).lt("end_date", t);
  for (const m of packs ?? []) {
    await admin.from("memberships").update({ status: "expired" }).eq("id", m.id);
    await syncPersonStatus(admin, m.person_id); out.packsExpired++;
  }
  const { data: dunning } = await admin.from("memberships").select("id").eq("status", "past_due").not("dunning_started_at", "is", null);
  for (const m of dunning ?? []) { if ((await runDunning(m.id)).length) out.dunning++; }
  return out;
}

/**
 * Store tabs billed on the 1st sit as pending "Store tab" payments. When Stripe is connected, charge each one to the
 * payer's card on file; the Stripe payment replaces the placeholder. No card or a decline leaves it pending for the desk.
 */
export async function chargeStoreTabs() {
  if (!getStripe()) return { charged: 0, failed: 0 };
  const admin = supabaseAdmin();
  const { data: rows } = await admin.from("payments").select("id, person_id, amount_cents, description").eq("status", "pending").eq("method", "card")
    .is("stripe_payment_intent_id", null).like("description", "Store tab%").limit(200);
  let charged = 0, failed = 0;
  for (const p of rows ?? []) {
    try {
      const pi = await chargeOneOff(p.person_id, p.amount_cents, p.description ?? "Store tab", null, null);
      const { data: real } = await admin.from("payments").select("id").eq("stripe_payment_intent_id", pi.id).single();
      if (real) { await admin.from("orders").update({ payment_id: real.id }).eq("payment_id", p.id); await admin.from("payments").delete().eq("id", p.id); }
      charged++;
    } catch (e) {
      failed++;
      await admin.from("payments").update({ failure_message: e instanceof Error ? e.message.slice(0, 300) : "Card charge failed" }).eq("id", p.id);
    }
  }
  return { charged, failed };
}
