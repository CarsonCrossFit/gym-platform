import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { PlanForm, type PlanRow } from "../forms";

export const dynamic = "force-dynamic";

export default async function PlatformPlans() {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("platform_plans").select("*").order("sort");
  const plans = (data ?? []) as PlanRow[];
  const blank: PlanRow = { key: "", name: "", tagline: "", price_month_cents: 0, price_year_cents: 0, member_limit: null, staff_limit: null, location_limit: 1, sms_included: 0, features: ["workouts", "community"], is_public: false, sort: plans.length + 1 };
  return (
    <div className="space-y-5">
      <PageHeader title="Plans" subtitle="What gyms pay for the software and what each plan includes. The prices are placeholders until you set them. Gyms already on a plan see changes right away." />
      {plans.map((p) => (
        <PhoneFold key={p.key} header title={p.name} summary={p.is_public ? "On the pricing page" : "Hidden (special deals only)"} subtitle={p.is_public ? "On the pricing page" : "Hidden (special deals only)"}><div className="px-5 pb-5 max-sm:px-4 max-sm:pt-3"><PlanForm plan={p} /></div></PhoneFold>
      ))}
      <PhoneFold header title="Add a plan"><div className="px-5 pb-5 max-sm:px-4 max-sm:pt-3"><PlanForm plan={blank} isNew /></div></PhoneFold>
    </div>
  );
}
