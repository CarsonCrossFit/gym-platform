import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Notice } from "@/components/ui";
import { PlanForm } from "../plan-form";
import { gymBaseUrl } from "@/lib/domains";
import { SetCrumb } from "@/components/breadcrumbs";

export const metadata = { title: "Edit plan" };

export default async function EditPlan({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const supabase = await supabaseServer();
  const { data: plan } = await supabase.from("plans").select("*").eq("id", id).eq("gym_id", ctx.gymId).single();
  if (!plan) notFound();
  const joinUrl = `${await gymBaseUrl(ctx.gymId, ctx.gymSlug)}/join/${ctx.gymSlug}/${plan.id}`;
  return (
    <div className="space-y-4">
      <SetCrumb id={id} label={plan.name} />
      <h2 className="text-lg font-bold">{plan.name}</h2>
      {sp.saved && <Notice tone="green" title="Plan created">{plan.stripe_price_id ? "It's in Stripe and ready to sell." : "Ready to sell at the desk."}</Notice>}
      {plan.visible_online && plan.is_active && (
        <Notice tone="blue" title="Online join link">
          <a href={joinUrl} target="_blank" className="underline break-all">{joinUrl}</a>
        </Notice>
      )}
      <PlanForm plan={plan} programs={ctx.settings.programs} />
    </div>
  );
}
