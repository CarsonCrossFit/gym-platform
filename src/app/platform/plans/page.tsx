import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, PageHeader } from "@/components/ui";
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
        <Card key={p.key}><CardHeader title={p.name} subtitle={p.is_public ? "On the pricing page" : "Hidden (special deals only)"} /><div className="px-5 pb-5"><PlanForm plan={p} /></div></Card>
      ))}
      <Card><CardHeader title="Add a plan" /><div className="px-5 pb-5"><PlanForm plan={blank} isNew /></div></Card>
    </div>
  );
}
