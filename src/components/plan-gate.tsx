import { requireContext } from "@/lib/context";
import { has, type FeatureKey, featureLabel, planFor } from "@/lib/plan";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, ButtonLink } from "@/components/ui";
import { Lock } from "lucide-react";

/** Shows the page when the gym's plan includes the feature; otherwise a friendly upgrade card (never an error). */
export async function PlanGate({ feature, children }: { feature: FeatureKey; children: React.ReactNode }) {
  const ctx = await requireContext();
  if (has(ctx.account, feature)) return <>{children}</>;
  const supabase = await supabaseServer();
  const { data: plans } = await supabase.from("platform_plans").select("key, name, features, sort");
  const p = planFor((plans ?? []) as { key: string; name: string; features: string[]; sort: number }[], feature);
  const owner = ctx.role === "owner";
  return (
    <Card className="p-8 text-center max-w-xl mx-auto mt-6" data-testid="plan-gate" data-feature={feature}>
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-strong"><Lock size={22} /></div>
      <h2 className="text-lg font-bold">{featureLabel(feature)}</h2>
      <p className="text-sm text-muted mt-1">
        {p ? <>This is part of the <b>{p.name}</b> plan. </> : null}Your gym is on <b>{ctx.account.plan_name}</b>.
        {owner ? " You can switch plans any time; nothing you've set up is lost." : " Ask the gym owner if you'd like it turned on."}
      </p>
      {owner && <ButtonLink href="/admin/settings/plan" className="mt-4">See plans</ButtonLink>}
    </Card>
  );
}
