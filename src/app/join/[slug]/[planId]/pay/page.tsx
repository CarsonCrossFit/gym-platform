import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { dollars as money } from "@/lib/utils";
import { intervalLabel } from "@/lib/billing-rules";
import { cardsReady } from "@/lib/stripe";
import { joinData } from "../../../data";
import { JoinShell } from "../../../shell";
import { PayButton } from "./pay-button";
import { CheckCircle2, Lock } from "lucide-react";

export const metadata = { title: "Payment" };

export default async function JoinPay({ params }: { params: Promise<{ slug: string; planId: string }> }) {
  const { slug, planId } = await params;
  const d = await joinData(slug);
  const plan = d?.plans.find((p) => p.id === planId);
  if (!d || !plan) notFound();
  const ctx = await getContext();
  if (!ctx?.personId) redirect(`/login?next=${encodeURIComponent(`/join/${slug}/${planId}/pay`)}`);
  const supabase = await supabaseServer();
  const [{ data: ws }, { data: current }] = await Promise.all([
    supabase.from("people_waiver_status").select("waiver_status").eq("person_id", ctx.personId).single(),
    supabase.from("memberships").select("id").eq("person_id", ctx.personId).in("status", ["active", "frozen", "past_due"]).limit(1),
  ]);
  const signed = ws?.waiver_status === "current";
  const first = plan.price_cents + (plan.signup_fee_cents || 0);
  return (
    <JoinShell name={d.name} brand={d.brand} step={{ n: signed ? 3 : 2, of: 3, label: signed ? "Payment" : "Waiver" }}>
      <h1 className="text-2xl font-bold tracking-tight">Almost there</h1>
      {(current ?? []).length > 0 && <p className="mt-2 text-sm rounded-lg px-3 py-2 bg-amber-50 text-amber-900">You already have an active membership. To switch plans, use <Link href="/app/membership" className="underline font-medium">My membership</Link> instead.</p>}
      <ol className="mt-5 space-y-3">
        <li className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4"><CheckCircle2 className="text-emerald-600" size={22} /><span className="font-medium">Account created</span></li>
        <li className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4">
          {signed ? <CheckCircle2 className="text-emerald-600" size={22} /> : <span className="h-[22px] w-[22px] rounded-full border-2 border-brand" />}
          <span className="font-medium flex-1">Waiver {signed ? "signed" : "not signed yet"}</span>
          {!signed && <Link href={`/sign/${ctx.personId}?back=${encodeURIComponent(`/join/${slug}/${planId}/pay`)}`} className="text-sm font-semibold text-brand-strong">Sign now</Link>}
        </li>
      </ol>
      <div className="mt-5 rounded-2xl border border-line bg-surface p-5 space-y-2 text-sm">
        <p className="flex justify-between"><span>{plan.name}</span><span className="font-medium">{money(plan.price_cents)}{intervalLabel(plan.interval)}</span></p>
        {plan.signup_fee_cents > 0 && <p className="flex justify-between"><span>Sign-up fee (one time)</span><span className="font-medium">{money(plan.signup_fee_cents)}</span></p>}
        <p className="flex justify-between border-t border-line pt-2 text-base"><span className="font-semibold">Due today</span><span className="font-semibold">{money(first)}</span></p>
        {intervalLabel(plan.interval) && <p className="text-muted">Then {money(plan.price_cents)} every {plan.interval}. Cancel online any time from the app.</p>}
        <p className="text-muted">Have a promo code? Enter it on the next screen.</p>
      </div>
      <div className="mt-5">
        {(await cardsReady(d.gym.id))
          ? <PayButton slug={slug} planId={planId} disabled={!signed} />
          : <p className="text-sm rounded-lg px-3 py-2 bg-amber-50 text-amber-900">Online payments aren&apos;t switched on yet. Please finish signing up at the front desk.</p>}
        <p className="mt-3 text-xs text-muted text-center inline-flex w-full items-center justify-center gap-1"><Lock size={12} />Payments are processed securely by Stripe. We never see your card number.</p>
      </div>
    </JoinShell>
  );
}
