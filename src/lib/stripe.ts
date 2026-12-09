import "server-only";
import Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabase/server";
import { isRecurring } from "@/lib/billing-rules";

let client: Stripe | null = null;

/** The Stripe client, or null when keys aren't set yet. */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!client) {
    // Local tests only: point a test key at a fake Stripe (tests/fake-stripe.mjs). Ignored for live keys.
    const fake = key.startsWith("sk_test_") && process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
    client = new Stripe(key, {
      appInfo: { name: process.env.NEXT_PUBLIC_PLATFORM_NAME || "GymOS" },
      ...(fake ? { host: fake.hostname, port: fake.port, protocol: fake.protocol.replace(":", "") as "http" | "https", telemetry: false } : {}),
    });
  }
  return client;
}

export function stripeMode(): "off" | "test" | "live" {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return "off";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

/** Per-gym request options. Today every gym uses the platform account; Phase 9
 *  (Stripe Connect) returns { stripeAccount } here so each gym is paid directly. */
export function gymOpts(_gymId: string): Stripe.RequestOptions {
  return {};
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
export async function ensureCustomer(personId: string) {
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("id, gym_id, first_name, last_name, email, phone, stripe_customer_id, household_id").eq("id", personId).single();
  if (!p) throw new BillingError("Person not found.");
  if (p.stripe_customer_id) return { customerId: p.stripe_customer_id as string, person: p };
  const c = await stripe.customers.create(
    {
      name: `${p.first_name} ${p.last_name}`.trim(),
      email: p.email ?? undefined,
      phone: p.phone ?? undefined,
      metadata: { gym_id: p.gym_id, person_id: p.id },
    },
    { ...gymOpts(p.gym_id), idempotencyKey: `customer-${p.id}` },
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
  const opts = gymOpts(plan.gym_id);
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
