import "server-only";
import Stripe from "stripe";
import { AsyncLocalStorage } from "node:async_hooks";
import { supabaseAdmin } from "@/lib/supabase/server";
import { isRecurring } from "@/lib/billing-rules";

// Which Stripe account the code below talks to. Each gym takes payments into its OWN Stripe account
// (Stripe Connect, direct charges); the platform owner's own gym keeps using the main keys.
// Code that only has a Stripe id (webhooks, "back from checkout" pages) runs inside withStripeAccount /
// withGymStripe, so getStripe() hands it a client for the right account.
// `gym` (when known) is the one gym whose records that account may touch: see assertGym.
const scope = new AsyncLocalStorage<{ account: string | null; gym?: string | null }>();
const clients = new Map<string, Stripe>();

function makeClient(key: string, account: string | null) {
  // Local tests only: point a test key at a fake Stripe (tests/fake-stripe.mjs). Ignored for live keys.
  const fake = key.startsWith("sk_test_") && process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  return new Stripe(key, {
    appInfo: { name: process.env.NEXT_PUBLIC_PLATFORM_NAME || "GymOS" },
    ...(account ? { stripeAccount: account } : {}),
    ...(fake ? { host: fake.hostname, port: fake.port, protocol: fake.protocol.replace(":", "") as "http" | "https", telemetry: false } : {}),
  });
}

/** The Stripe client for the account in scope (a gym's connected account), or the platform's. Null when keys aren't set. */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  const account = scope.getStore()?.account ?? null;
  const k = account ?? "_platform";
  let c = clients.get(k);
  if (!c) { c = makeClient(key, account); clients.set(k, c); }
  return c;
}

/** The platform's own Stripe account, whatever is in scope (gym software subscriptions, Connect itself). */
export function platformStripe(): Stripe | null {
  return scope.run({ account: null }, () => getStripe());
}

export function stripeMode(): "off" | "test" | "live" {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return "off";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

export type GymStripe = { account: string | null; direct: boolean; ready: boolean; via: string | null; name: string | null; due: string[] };

/** Where a gym's card payments go: its connected Stripe account, or (the platform's own gym) the main account. */
export async function gymStripe(gymId: string): Promise<GymStripe> {
  const { data } = await supabaseAdmin().from("gym_accounts")
    .select("uses_platform_stripe, stripe_connect_id, stripe_connect_ready, stripe_connect_via, stripe_connect_name, stripe_connect_due").eq("gym_id", gymId).maybeSingle();
  // installs from before Phase 9 have no account row: they are the platform's own gym
  if (!data) return { account: null, direct: true, ready: true, via: null, name: null, due: [] };
  return {
    account: data.stripe_connect_id ?? null, direct: !!data.uses_platform_stripe && !data.stripe_connect_id,
    ready: !!data.stripe_connect_ready, via: data.stripe_connect_via ?? null, name: data.stripe_connect_name ?? null, due: data.stripe_connect_due ?? [],
  };
}

/** Request options that send a call to the gym's own Stripe account. Refuses for a gym that hasn't connected one. */
export async function gymOpts(gymId: string): Promise<Stripe.RequestOptions> {
  const g = await gymStripe(gymId);
  if (g.account) return { stripeAccount: g.account };
  if (g.direct) return {};
  throw new BillingError("Card payments aren't set up for this gym yet. The owner connects Stripe in Settings > Connections.");
}

/** Run code that only has Stripe ids against one gym's Stripe account. */
export async function withGymStripe<T>(gymId: string, fn: () => Promise<T>): Promise<T> {
  const o = await gymOpts(gymId);
  return scope.run({ account: o.stripeAccount ?? null, gym: gymId }, fn);
}
export function withStripeAccount<T>(account: string | null, fn: () => Promise<T>, gym?: string | null): Promise<T> {
  return scope.run({ account, gym }, fn);
}

/** A Stripe object pointed at a record of a different gym than the account it came from. */
export class OtherGymError extends Error {}

/** Stripe metadata is free text that a gym can set in its own Stripe account, so before a webhook or a
 *  "back from checkout" page changes a record, check the record belongs to the gym that owns the account. */
export function assertGym(gymId: string | null | undefined) {
  const want = scope.getStore()?.gym;
  if (want && gymId && gymId !== want) throw new OtherGymError("That Stripe record belongs to another gym.");
}

/** The platform's cut of a member payment, for gyms on their own Stripe account (0 unless set in the owner console). */
export async function platformFee(gymId: string, amountCents: number): Promise<{ application_fee_amount?: number }> {
  const bps = await feeBps(gymId);
  if (!bps || amountCents <= 0) return {};
  return { application_fee_amount: Math.floor((amountCents * bps) / 10_000) };
}
export async function platformFeePercent(gymId: string): Promise<{ application_fee_percent?: number }> {
  const bps = await feeBps(gymId);
  return bps ? { application_fee_percent: bps / 100 } : {};
}
async function feeBps(gymId: string) {
  const g = await gymStripe(gymId);
  if (!g.account) return 0;
  const { data } = await supabaseAdmin().from("platform_settings").select("platform_fee_bps").eq("id", true).maybeSingle();
  return Number(data?.platform_fee_bps ?? 0);
}

export function requireStripe() {
  const s = getStripe();
  if (!s) throw new BillingError("Card payments aren't connected yet. Add your Stripe keys first (Settings > Connections).");
  return s;
}

export class BillingError extends Error {}

/** Turns Stripe's errors into something a person at the front desk can act on. */
export function friendlyStripeError(e: unknown): string {
  if (e instanceof BillingError) return e.message;
  const err = e as { type?: string; code?: string; message?: string; decline_code?: string };
  if (err?.type === "StripeCardError") return err.message || "The card was declined.";
  if (err?.code === "resource_missing") return "Stripe couldn't find that record. It may have been deleted in Stripe.";
  if (err?.type === "StripeAuthenticationError") return "Stripe rejected the API key. Check the keys in your hosting settings.";
  return err?.message || "Something went wrong talking to Stripe. Try again.";
}

/** Finds or creates the Stripe customer for a person, and remembers it. */
export async function ensureCustomer(personId: string, o: { fresh?: boolean } = {}) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("id, gym_id, first_name, last_name, email, phone, stripe_customer_id, household_id").eq("id", personId).single();
  if (!p) throw new BillingError("Person not found.");
  if (p.stripe_customer_id && !o.fresh) return { customerId: p.stripe_customer_id as string, person: p };
  const c = await stripe.customers.create(
    {
      name: `${p.first_name} ${p.last_name}`.trim(),
      email: p.email ?? undefined,
      phone: p.phone ?? undefined,
      metadata: { gym_id: p.gym_id, person_id: p.id },
    },
    // a fresh one (the saved customer was deleted in Stripe) needs its own key, or Stripe replays the old answer
    { ...(await gymOpts(p.gym_id)), idempotencyKey: o.fresh ? `customer-${p.id}-${Date.now()}` : `customer-${p.id}` },
  );
  await admin.from("people").update({ stripe_customer_id: c.id }).eq("id", p.id);
  return { customerId: c.id, person: { ...p, stripe_customer_id: c.id } };
}

type PlanRow = {
  id: string; gym_id: string; name: string; kind: string; price_cents: number; interval: string | null;
  description: string | null; is_active: boolean; stripe_product_id: string | null; stripe_price_id: string | null;
};

/** Creates or updates the plan's Stripe product and price. Prices can't change in
 *  Stripe, so a new price is made (and the old one archived) when amount or interval changes. */
export async function syncPlanToStripe(planId: string) {
  const stripe = getStripe();
  if (!stripe) return { skipped: true as const };
  const admin = supabaseAdmin();
  const { data: plan } = await admin.from("plans").select("*").eq("id", planId).single<PlanRow>();
  if (!plan) throw new BillingError("Plan not found.");
  const opts = await gymOpts(plan.gym_id);
  let productId = plan.stripe_product_id;
  const productFields = {
    name: plan.name,
    active: plan.is_active,
    description: plan.description || undefined,
    metadata: { gym_id: plan.gym_id, plan_id: plan.id, kind: plan.kind },
  };
  if (productId) {
    await stripe.products.update(productId, productFields, opts);
  } else {
    const prod = await stripe.products.create(productFields, { ...opts, idempotencyKey: `product-${plan.id}` });
    productId = prod.id;
  }

  let priceId = plan.stripe_price_id;
  let needsNew = !priceId;
  if (priceId) {
    const cur = await stripe.prices.retrieve(priceId, {}, opts);
    const curInterval = cur.recurring?.interval ?? "once";
    needsNew = cur.unit_amount !== plan.price_cents || curInterval !== (plan.interval ?? "once") || !cur.active;
    if (needsNew && cur.active) await stripe.prices.update(priceId, { active: false }, opts);
  }
  if (needsNew) {
    const recurring = isRecurring(plan.interval) ? { interval: plan.interval as "week" | "month" | "year" } : undefined;
    const price = await stripe.prices.create(
      { product: productId, currency: "usd", unit_amount: plan.price_cents, recurring, metadata: { gym_id: plan.gym_id, plan_id: plan.id } },
      opts,
    );
    priceId = price.id;
    await stripe.products.update(productId, { default_price: priceId }, opts);
  }
  await admin.from("plans").update({ stripe_product_id: productId, stripe_price_id: priceId, stripe_synced_at: new Date().toISOString() }).eq("id", plan.id);
  return { productId, priceId };
}

/** Makes sure a plan has a Stripe price before selling it. */
export async function priceFor(planId: string) {
  const admin = supabaseAdmin();
  const { data: plan } = await admin.from("plans").select("stripe_price_id").eq("id", planId).single();
  if (plan?.stripe_price_id) return plan.stripe_price_id as string;
  const r = await syncPlanToStripe(planId);
  if ("skipped" in r) throw new BillingError("Card payments aren't connected yet.");
  return r.priceId as string;
}

export function unix(d: number | null | undefined) {
  return d ? new Date(d * 1000) : null;
}

export function isoDate(d: Date | null) {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** Can this gym take card payments right now? (Its own Stripe account is ready, or it uses the main keys.) */
export async function cardsReady(gymId: string) {
  if (!process.env.STRIPE_SECRET_KEY) return false;
  const g = await gymStripe(gymId);
  return g.direct || (!!g.account && g.ready);
}
