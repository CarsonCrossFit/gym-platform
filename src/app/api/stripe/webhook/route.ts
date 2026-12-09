import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase/server";
import { completeCheckout, onInvoiceFailed, onInvoicePaid, onSubscriptionChanged, recordPaymentIntent, syncInvoice } from "@/lib/billing";

// Stripe calls this for every billing event. The signature is verified, and each event id is
// stored so a retried delivery is never processed twice.
export async function POST(req: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return new NextResponse("Stripe not configured", { status: 503 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new NextResponse("Bad signature", { status: 400 });
  }
  const admin = supabaseAdmin();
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
    await admin.from("stripe_events").update({ error: String((e as Error)?.message ?? e).slice(0, 500) }).eq("id", event.id);
    return new NextResponse("Handler error", { status: 500 }); // Stripe retries
  }
}
