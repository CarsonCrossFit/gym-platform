import "server-only";
import type Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabase/server";
import { platformStripe, BillingError, unix } from "@/lib/stripe";
import { siteUrl } from "@/lib/site";
import { resendSend } from "@/lib/email";
import { PLATFORM_NAME } from "@/lib/brand";

// Gyms pay the platform for the software: Stripe Billing on the platform's OWN Stripe account (never a gym's).
// Stripe holds the card, retries failed payments (Smart Retries) and sends receipts; this file mirrors
// the subscription onto gym_accounts so the app knows who is on trial, paying, behind, or paused.
// Everything here is tagged metadata.kind = "gym_software" + software_gym_id, which the member-billing
// webhook code never reads (it looks at gym_id / membership_id), so the two can't be mixed up.

type Admin = ReturnType<typeof supabaseAdmin>;
export type Interval = "month" | "year";
export const SOFTWARE_KIND = "gym_software";

function stripe() {
  const s = platformStripe();
  if (!s) throw new BillingError("Card billing for the software isn't switched on yet.");
  return s;
}

/** Stripe price for a plan at its current price; a new one is made when the price in the console changes. */
async function softwarePrice(admin: Admin, planKey: string, interval: Interval) {
  const { data: p } = await admin.from("platform_plans").select("*").eq("key", planKey).single();
  if (!p) throw new BillingError("That plan isn't available.");
  const cents = interval === "year" ? p.price_year_cents : p.price_month_cents;
  if (!cents) throw new BillingError(`The ${p.name} plan has no ${interval === "year" ? "yearly" : "monthly"} price.`);
  const key = `${interval}:${cents}`;
  const prices = (p.stripe_prices ?? {}) as Record<string, string>;
  if (prices[key]) return { price: prices[key], plan: p, cents };
  const s = stripe();
  let product = p.stripe_product_id as string | null;
  if (!product) {
    product = (await s.products.create({ name: `${PLATFORM_NAME} ${p.name}`, metadata: { kind: SOFTWARE_KIND, plan_key: p.key } }, { idempotencyKey: `sw-product-${p.key}` })).id;
    await admin.from("platform_plans").update({ stripe_product_id: product }).eq("key", p.key);
  }
  const price = await s.prices.create({ product, currency: "usd", unit_amount: cents, recurring: { interval }, metadata: { kind: SOFTWARE_KIND, plan_key: p.key } },
    { idempotencyKey: `sw-price-${p.key}-${key}-${product}` });
  await admin.from("platform_plans").update({ stripe_prices: { ...prices, [key]: price.id } }).eq("key", p.key);
  return { price: price.id, plan: p, cents };
}

async function account(admin: Admin, gymId: string) {
  const { data } = await admin.from("gym_accounts").select("*").eq("gym_id", gymId).single();
  if (!data) throw new BillingError("This gym has no software account.");
  return data;
}

async function activeMembers(admin: Admin, gymId: string) {
  const { data } = await admin.from("people").select("id, tags").eq("gym_id", gymId).is("archived_at", null).eq("is_sample", false).in("status", ["active", "trial", "past_due", "frozen"]);
  return (data ?? []).filter((p) => !(p.tags ?? []).includes("staff")).length;
}

/** A plan the gym can move to: refuse when it already has more members or staff than the plan allows. */
async function fits(admin: Admin, gymId: string, plan: { name: string; member_limit: number | null; staff_limit: number | null }) {
  if (plan.member_limit) {
    const n = await activeMembers(admin, gymId);
    if (n > plan.member_limit) throw new BillingError(`${plan.name} is for up to ${plan.member_limit} active members and you have ${n}. Pick a bigger plan.`);
  }
  if (plan.staff_limit) {
    const { count } = await admin.from("gym_users").select("user_id", { count: "exact", head: true }).eq("gym_id", gymId).in("role", ["owner", "manager", "front_desk", "coach"]);
    if ((count ?? 0) > plan.staff_limit) throw new BillingError(`${plan.name} is for up to ${plan.staff_limit} staff logins and you have ${count}. Pick a bigger plan.`);
  }
}

async function customerFor(admin: Admin, gymId: string, owner: { email: string | null; name: string }) {
  const a = await account(admin, gymId);
  if (a.stripe_customer_id) return a.stripe_customer_id as string;
  const c = await stripe().customers.create({ name: owner.name, ...(owner.email ? { email: owner.email } : {}), metadata: { kind: SOFTWARE_KIND, software_gym_id: gymId } },
    { idempotencyKey: `sw-customer-${gymId}` });
  await admin.from("gym_accounts").update({ stripe_customer_id: c.id }).eq("gym_id", gymId);
  return c.id;
}

/** Stripe's checkout page to start paying. During a trial the card is saved and the first charge waits for the trial to end. */
export async function startSoftwareCheckout(gymId: string, planKey: string, interval: Interval, owner: { email: string | null; gymName: string }) {
  const admin = supabaseAdmin();
  const a = await account(admin, gymId);
  if (a.status === "comped") throw new BillingError("Your own gym is free.");
  if (a.stripe_subscription_id && a.status !== "cancelled") throw new BillingError("You already pay by card. Change the plan below, or update the card with Manage billing.");
  const { price, plan } = await softwarePrice(admin, planKey, interval);
  if (!plan.is_public) throw new BillingError("That plan isn't available.");
  await fits(admin, gymId, plan);
  const customer = await customerFor(admin, gymId, { email: owner.email, name: owner.gymName });
  const trialEnd = a.status === "trial" && a.trial_ends_at ? Math.floor(new Date(a.trial_ends_at).getTime() / 1000) : null;
  const meta = { kind: SOFTWARE_KIND, software_gym_id: gymId, plan_key: planKey };
  const session = await stripe().checkout.sessions.create({
    mode: "subscription", customer, client_reference_id: gymId,
    line_items: [{ price, quantity: 1 }],
    payment_method_collection: "always",
    metadata: meta,
    subscription_data: {
      metadata: meta,
      // Stripe needs a trial end at least 2 days out; closer than that, billing simply starts now
      ...(trialEnd && trialEnd > Date.now() / 1000 + 2 * 86400 + 600 ? { trial_end: trialEnd } : {}),
    },
    success_url: `${siteUrl()}/admin/settings/plan?billing=done&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}/admin/settings/plan`,
  });
  return session.url!;
}

/** Back from checkout (or the webhook): save the subscription. Only for the gym that started it. */
export async function finishSoftwareCheckout(sessionId: string, gymId?: string) {
  const s = stripe();
  const session = await s.checkout.sessions.retrieve(sessionId);
  const gym = session.metadata?.software_gym_id;
  if (session.metadata?.kind !== SOFTWARE_KIND || !gym || (gymId && gym !== gymId)) return false;
  if (session.status !== "complete" || !session.subscription) return false;
  const sub = await s.subscriptions.retrieve(typeof session.subscription === "string" ? session.subscription : session.subscription.id, { expand: ["default_payment_method"] });
  await syncSoftwareSubscription(sub, { checkout: true });
  return true;
}

const statusFor = (sub: Stripe.Subscription, current: string) => {
  switch (sub.status) {
    case "trialing": return "trial";
    case "active": return "active";
    case "past_due": return current === "read_only" ? "read_only" : "past_due";
    case "unpaid": return "read_only";
    case "canceled": case "incomplete_expired": return current === "trial" && sub.status === "incomplete_expired" ? "trial" : "cancelled";
    case "incomplete": return current;
    default: return current;
  }
};

/** Mirror a software subscription onto the gym's account (webhooks and our own changes). */
export async function syncSoftwareSubscription(sub: Stripe.Subscription, o: { checkout?: boolean } = {}) {
  const admin = supabaseAdmin();
  const gymId = sub.metadata?.software_gym_id;
  if (sub.metadata?.kind !== SOFTWARE_KIND || !gymId) return;
  const a = await account(admin, gymId);
  if (a.status === "comped") return;
  // an old subscription (replaced by a newer one) can't move the account
  if (a.stripe_subscription_id && a.stripe_subscription_id !== sub.id && !o.checkout) return;
  const item = sub.items.data[0];
  const status = statusFor(sub, a.status);
  const planKey = sub.metadata?.plan_key || a.plan_key;
  const pm = sub.default_payment_method;
  const card = pm && typeof pm === "object" && pm.card ? `${cap(pm.card.brand)} ending ${pm.card.last4}` : a.card_label;
  const patch: Record<string, unknown> = {
    stripe_subscription_id: sub.id, plan_key: planKey, status,
    billing_interval: item?.price?.recurring?.interval === "year" ? "year" : "month",
    current_period_end: unix(item?.current_period_end)?.toISOString() ?? null,
    cancel_at_period_end: !!sub.cancel_at_period_end, card_label: card,
    past_due_since: status === "past_due" ? (a.past_due_since ?? new Date().toISOString()) : status === "read_only" ? a.past_due_since : null,
    paused_at: status === "read_only" ? (a.paused_at ?? new Date().toISOString()) : null,
    cancelled_at: status === "cancelled" ? (a.cancelled_at ?? new Date().toISOString()) : null,
  };
  if (sub.status === "trialing" && sub.trial_end) patch.trial_ends_at = unix(sub.trial_end)!.toISOString();
  await admin.from("gym_accounts").update(patch).eq("gym_id", gymId);
  const action = o.checkout && a.stripe_subscription_id !== sub.id ? "subscribed"
    : status !== a.status ? `billing_${status}` : planKey !== a.plan_key ? "plan_changed" : null;
  if (action) await admin.from("platform_audit").insert({ gym_id: gymId, action, detail: { from: a.status, to: status, plan: planKey, sub: sub.id } });
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A software invoice was paid or failed: re-read the subscription; tell the owner when a payment fails. */
export async function onSoftwareInvoice(inv: Stripe.Invoice, paid: boolean) {
  const subRef = inv.parent?.subscription_details?.subscription;
  const subId = typeof subRef === "string" ? subRef : subRef?.id;
  if (!subId) return;
  const sub = await stripe().subscriptions.retrieve(subId, { expand: ["default_payment_method"] });
  await syncSoftwareSubscription(sub);
  if (!paid && inv.amount_due > 0) {
    const gymId = sub.metadata?.software_gym_id;
    if (gymId) await mailOwner(gymId, "Your gym software payment didn't go through",
      `<p>We couldn't take the payment of $${(inv.amount_due / 100).toFixed(2)} for ${PLATFORM_NAME}. Stripe will try again over the next few days.</p>
       <p>Update the card here: <a href="${siteUrl()}/admin/settings/plan">Settings &gt; Plan &amp; billing</a>. Your members' bookings and payments keep working.</p>`);
  }
}

/** Move a paying gym to another plan (Stripe prorates the difference on the next bill). */
export async function changeSoftwarePlan(gymId: string, planKey: string, interval: Interval) {
  const admin = supabaseAdmin();
  const a = await account(admin, gymId);
  if (!a.stripe_subscription_id) throw new BillingError("Add a card first.");
  const { price, plan } = await softwarePrice(admin, planKey, interval);
  if (!plan.is_public) throw new BillingError("That plan isn't available.");
  await fits(admin, gymId, plan);
  const s = stripe();
  const sub = await s.subscriptions.retrieve(a.stripe_subscription_id);
  const updated = await s.subscriptions.update(sub.id, {
    items: [{ id: sub.items.data[0].id, price }], proration_behavior: "create_prorations",
    metadata: { ...sub.metadata, plan_key: planKey }, expand: ["default_payment_method"],
  });
  await syncSoftwareSubscription(updated);
  return plan.name as string;
}

/** Cancel at the end of the paid period (or undo that). */
export async function setSoftwareCancel(gymId: string, cancel: boolean) {
  const admin = supabaseAdmin();
  const a = await account(admin, gymId);
  if (!a.stripe_subscription_id) throw new BillingError("There's no card subscription to cancel.");
  const sub = await stripe().subscriptions.update(a.stripe_subscription_id, { cancel_at_period_end: cancel, expand: ["default_payment_method"] });
  await syncSoftwareSubscription(sub);
  return unix(sub.items.data[0]?.current_period_end ?? null);
}

/** Stripe's own billing page: change card, see and download invoices. */
export async function softwarePortal(gymId: string) {
  const admin = supabaseAdmin();
  const a = await account(admin, gymId);
  if (!a.stripe_customer_id) throw new BillingError("Add a card first.");
  const s = await stripe().billingPortal.sessions.create({ customer: a.stripe_customer_id, return_url: `${siteUrl()}/admin/settings/plan` });
  return s.url;
}

async function mailOwner(gymId: string, subject: string, html: string) {
  const admin = supabaseAdmin();
  const { data: owners } = await admin.from("gym_users").select("email").eq("gym_id", gymId).eq("role", "owner");
  for (const o of owners ?? []) if (o.email) await resendSend({ to: o.email, subject, html, fromName: PLATFORM_NAME }).catch(() => null);
}

/** Nightly: trial reminders, trials that ended without a card, and software bills unpaid past the grace period. */
export async function softwareDaily(now = new Date()) {
  const admin = supabaseAdmin();
  const { data: st } = await admin.from("platform_settings").select("grace_days").eq("id", true).maybeSingle();
  const grace = Number(st?.grace_days ?? 14);
  const out = { reminded: 0, trialsEnded: 0, paused: 0 };
  const { data: trials } = await admin.from("gym_accounts").select("gym_id, trial_ends_at, trial_reminded_at, stripe_subscription_id")
    .eq("status", "trial").not("trial_ends_at", "is", null);
  for (const t of trials ?? []) {
    const ends = new Date(t.trial_ends_at!);
    if (t.stripe_subscription_id) continue;   // card on file: Stripe starts billing when the trial ends
    if (ends <= now) {
      await admin.from("gym_accounts").update({ status: "read_only", paused_at: now.toISOString() }).eq("gym_id", t.gym_id).eq("status", "trial");
      await admin.from("platform_audit").insert({ gym_id: t.gym_id, action: "trial_ended", detail: { at: ends.toISOString() } });
      await mailOwner(t.gym_id, "Your free trial has ended",
        `<p>Your ${PLATFORM_NAME} trial ended, so staff screens are look-only for now. Nothing is deleted, and your members can still book and pay.</p>
         <p>Pick a plan and add a card to carry on: <a href="${siteUrl()}/admin/settings/plan">Settings &gt; Plan &amp; billing</a>.</p>`);
      out.trialsEnded++;
    } else if (ends.getTime() - now.getTime() <= 3 * 86400_000 && !t.trial_reminded_at) {
      await admin.from("gym_accounts").update({ trial_reminded_at: now.toISOString() }).eq("gym_id", t.gym_id);
      const days = Math.max(1, Math.ceil((ends.getTime() - now.getTime()) / 86400_000));
      await mailOwner(t.gym_id, `Your free trial ends in ${days} day${days === 1 ? "" : "s"}`,
        `<p>Your ${PLATFORM_NAME} trial ends on ${ends.toDateString()}. Add a card now and nothing changes: the first charge waits until the trial is over.</p>
         <p><a href="${siteUrl()}/admin/settings/plan">Choose a plan and add a card</a></p>`);
      out.reminded++;
    }
  }
  const cutoff = new Date(now.getTime() - grace * 86400_000).toISOString();
  const { data: late } = await admin.from("gym_accounts").select("gym_id").eq("status", "past_due").lt("past_due_since", cutoff);
  for (const l of late ?? []) {
    await admin.from("gym_accounts").update({ status: "read_only", paused_at: now.toISOString() }).eq("gym_id", l.gym_id).eq("status", "past_due");
    await admin.from("platform_audit").insert({ gym_id: l.gym_id, action: "billing_read_only", detail: { grace_days: grace } });
    await mailOwner(l.gym_id, "Your gym software is paused",
      `<p>The ${PLATFORM_NAME} bill has been unpaid for ${grace} days, so staff screens are look-only until it's paid. Members can still book and pay.</p>
       <p><a href="${siteUrl()}/admin/settings/plan">Update the card</a> and everything opens again right away.</p>`);
    out.paused++;
  }
  return out;
}

/** Is this webhook event about a gym's software subscription (not a member payment)? */
export function isSoftwareEvent(o: unknown) {
  const x = o as { metadata?: Record<string, string> | null; parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null };
  return x?.metadata?.kind === SOFTWARE_KIND || x?.parent?.subscription_details?.metadata?.kind === SOFTWARE_KIND;
}
