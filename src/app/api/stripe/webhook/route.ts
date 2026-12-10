import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { platformStripe, withStripeAccount, OtherGymError } from "@/lib/stripe";
import { onAccountEvent } from "@/lib/stripe-connect";
import { finishSoftwareCheckout, isSoftwareEvent, onSoftwareInvoice, syncSoftwareSubscription } from "@/lib/software-billing";
import { supabaseAdmin } from "@/lib/supabase/server";
import { completeCheckout, onInvoiceFailed, onInvoicePaid, onSubscriptionChanged, recordPaymentIntent, syncInvoice } from "@/lib/billing";

// Stripe calls this for every billing event. The signature is verified, and each event id is
// stored so a retried delivery is never processed twice. Two Stripe endpoints point here: the platform's
// own account (STRIPE_WEBHOOK_SECRET) and "events on connected accounts" (STRIPE_CONNECT_WEBHOOK_SECRET),
// which carry event.account: the gym whose Stripe account it happened in.
export async function POST(req: Request) {
  const stripe = platformStripe();
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(Boolean) as string[];
  if (!stripe || !secrets.length) return new NextResponse("Stripe not configured", { status: 503 });
  const body = await req.text();
  let event: Stripe.Event | null = null;
  for (const secret of secrets) {
    try { event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret); break; } catch { /* try the other endpoint's secret */ }
  }
  if (!event) return new NextResponse("Bad signature", { status: 400 });
  const admin = supabaseAdmin();

  // A gym's own Stripe account: only accounts connected to a gym here, and handled inside that account.
  const account = event.account ?? null;
  // A gym paying the platform for the software (the platform's own account, tagged gym_software)
  if (!account && isSoftwareEvent(event.data.object)) return handleSoftware(event, admin);
  let gymId: string | null = null;   // the only gym this event may touch
  if (account) {
    if (event.type === "account.updated" || event.type === "account.application.deauthorized") {
      await onAccountEvent(account, event.type === "account.updated" ? "updated" : "deauthorized");
      return NextResponse.json({ ok: true });
    }
    const { data: gym } = await admin.from("gym_accounts").select("gym_id").eq("stripe_connect_id", account).maybeSingle();
    if (!gym) return NextResponse.json({ ok: true, ignored: "unknown account" });
    // a gym's Stripe account can only ever touch that gym's records
    if (metaGym(event) && metaGym(event) !== gym.gym_id) return NextResponse.json({ ok: true, ignored: "other gym" });
    gymId = gym.gym_id;
  } else {
    if (metaGym(event)) {
      // the platform's own account only carries payments for the gym that uses it directly
      const { data: a } = await admin.from("gym_accounts").select("uses_platform_stripe, stripe_connect_id").eq("gym_id", metaGym(event)!).maybeSingle();
      if (a && (!a.uses_platform_stripe || a.stripe_connect_id)) return NextResponse.json({ ok: true, ignored: "gym has its own account" });
    }
    const { data: direct } = await admin.from("gym_accounts").select("gym_id").eq("uses_platform_stripe", true).is("stripe_connect_id", null);
    gymId = direct?.length === 1 ? direct[0].gym_id : null;
  }
  return withStripeAccount(account, () => handle(event, admin), gymId);
}

async function handleSoftware(event: Stripe.Event, admin: ReturnType<typeof supabaseAdmin>) {
  const { data: seen } = await admin.from("stripe_events").select("processed_at").eq("id", event.id).maybeSingle();
  if (seen?.processed_at) return NextResponse.json({ ok: true, duplicate: true });
  if (!seen) await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  try {
    const o = event.data.object as unknown;
    switch (event.type) {
      case "checkout.session.completed":
        await finishSoftwareCheckout((o as Stripe.Checkout.Session).id);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncSoftwareSubscription(o as Stripe.Subscription);
        break;
      case "invoice.paid":
        await onSoftwareInvoice(o as Stripe.Invoice, true);
        break;
      case "invoice.payment_failed":
        await onSoftwareInvoice(o as Stripe.Invoice, false);
        break;
    }
    await admin.from("stripe_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", event.id);
    return NextResponse.json({ ok: true, software: true });
  } catch (e) {
    await admin.from("stripe_events").update({ error: String((e as Error)?.message ?? e).slice(0, 500) }).eq("id", event.id);
    return new NextResponse("Handler error", { status: 500 });
  }
}

type Meta = Record<string, string> | null | undefined;
function metaGym(event: Stripe.Event): string | null {
  const o = event.data.object as { metadata?: Meta; subscription_details?: { metadata?: Meta } | null; parent?: { subscription_details?: { metadata?: Meta } | null } | null };
  return o.metadata?.gym_id || o.parent?.subscription_details?.metadata?.gym_id || o.subscription_details?.metadata?.gym_id || null;
}

async function handle(event: Stripe.Event, admin: ReturnType<typeof supabaseAdmin>) {
  const { data: seen } = await admin.from("stripe_events").select("processed_at").eq("id", event.id).maybeSingle();
  if (seen?.processed_at) return NextResponse.json({ ok: true, duplicate: true });
  if (!seen) await admin.from("stripe_events").insert({ id: event.id, type: event.type });

  try {
    const o = event.data.object as unknown;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await completeCheckout((o as Stripe.Checkout.Session).id);
        break;
      case "invoice.paid":
        await onInvoicePaid(o as Stripe.Invoice);
        break;
      case "invoice.payment_failed":
        await onInvoiceFailed(o as Stripe.Invoice);
        break;
      case "invoice.finalized":
      case "invoice.voided":
      case "invoice.marked_uncollectible":
        await syncInvoice(o as Stripe.Invoice);
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed":
        await onSubscriptionChanged(o as Stripe.Subscription);
        break;
      case "payment_intent.succeeded":
      case "payment_intent.payment_failed": {
        const pi = o as Stripe.PaymentIntent;
        if (pi.metadata?.kind === "one_off" || pi.metadata?.kind === "membership") await recordPaymentIntent(pi.id);
        break;
      }
      case "charge.refunded": {
        const ch = o as Stripe.Charge;
        if (ch.payment_intent) {
          await admin.from("payments").update({
            refunded_cents: ch.amount_refunded, status: ch.amount_refunded >= ch.amount ? "refunded" : "partially_refunded",
          }).eq("stripe_payment_intent_id", ch.payment_intent as string);
        }
        break;
      }
      case "charge.dispute.created": {
        const d = o as Stripe.Dispute;
        const pi = typeof d.payment_intent === "string" ? d.payment_intent : d.payment_intent?.id;
        if (pi) {
          const { data: p } = await admin.from("payments").update({ status: "disputed" }).eq("stripe_payment_intent_id", pi).select("gym_id, person_id").maybeSingle();
          if (p?.person_id) await admin.from("activities").insert({ gym_id: p.gym_id, person_id: p.person_id, kind: "task", body: `Payment disputed (chargeback) for $${(d.amount / 100).toFixed(2)}. Respond in Stripe before the deadline.`, due_at: new Date().toISOString() });
        }
        break;
      }
    }
    await admin.from("stripe_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", event.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof OtherGymError) {
      // points at another gym's records: never retried, never applied
      await admin.from("stripe_events").update({ processed_at: new Date().toISOString(), error: `ignored: ${e.message}` }).eq("id", event.id);
      return NextResponse.json({ ok: true, ignored: "other gym" });
    }
    await admin.from("stripe_events").update({ error: String((e as Error)?.message ?? e).slice(0, 500) }).eq("id", event.id);
    return new NextResponse("Handler error", { status: 500 }); // Stripe retries
  }
}
