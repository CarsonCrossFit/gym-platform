import { notFound } from "next/navigation";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui";
import { completeCheckout } from "@/lib/billing";
import { withGymStripe } from "@/lib/stripe";
import { fmtDate } from "@/lib/utils";
import { joinData } from "../../../data";
import { JoinShell } from "../../../shell";
import { PartyPopper, Clock } from "lucide-react";

export const metadata = { title: "Welcome" };

export default async function JoinDone({ params, searchParams }: { params: Promise<{ slug: string; planId: string }>; searchParams: Promise<{ session_id?: string }> }) {
  const [{ slug, planId }, sp] = await Promise.all([params, searchParams]);
  const d = await joinData(slug);
  const plan = d?.plans.find((p) => p.id === planId);
  if (!d || !plan) notFound();
  let ok = false;
  if (sp.session_id) {
    try { ok = (await withGymStripe(d.gym.id, () => completeCheckout(sp.session_id!))).done; } catch { ok = false; }
  }
  const ctx = await getContext();
  let nextBill: string | null = null;
  if (ctx?.personId) {
    const supabase = await supabaseServer();
    const { data } = await supabase.from("memberships").select("next_bill_date, status").eq("person_id", ctx.personId).eq("plan_id", planId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    nextBill = data?.next_bill_date ?? null;
    ok = ok || data?.status === "active";
  }
  return (
    <JoinShell name={d.name} brand={d.brand}>
      <div className="text-center py-8">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-soft text-brand-strong">{ok ? <PartyPopper size={30} /> : <Clock size={30} />}</div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">{ok ? `Welcome to ${d.name}!` : "Payment processing"}</h1>
        <p className="text-muted mt-2">
          {ok ? <>Your <span className="font-medium text-ink">{plan.name}</span> membership is active.{nextBill ? ` Your next bill is on ${fmtDate(nextBill)}.` : ""}</> : "Bank payments can take a few days to clear. We'll email you once it's done."}
        </p>
        <div className="mt-6 space-y-2 max-w-xs mx-auto">
          <ButtonLink href="/app" size="lg" className="w-full">Open the app</ButtonLink>
          <p className="text-xs text-muted">Tip: add it to your home screen so it opens like an app.</p>
        </div>
      </div>
    </JoinShell>
  );
}
