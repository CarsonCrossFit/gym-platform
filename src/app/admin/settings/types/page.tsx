import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { getCoaches } from "@/lib/schedule";
import { usageByKey } from "@/lib/event-usage";
import { classTypes, services, colorFor } from "@/lib/event-types";
import { Tabs } from "@/components/ui";
import { ProgramList, AppointmentTypes, type ApptType } from "./types-client";

export const metadata = { title: "Class & appointment types" };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  const tab = sp.tab === "appointments" || sp.tab === "services" ? sp.tab : "classes";
  const supabase = await supabaseServer();
  const programs = ctx.settings.programs;
  const [usage, coaches, { data: res }] = await Promise.all([
    usageByKey(ctx.gymId),
    tab === "appointments" ? getCoaches(ctx) : Promise.resolve([]),
    supabase.from("resources").select("id, kind, name, description, color, booking, plan_key, staff_person_id, slot_minutes, buffer_minutes, min_notice_minutes, max_per_day, hours, is_active")
      .eq("gym_id", ctx.gymId).order("sort_order").order("name"),
  ]);
  const svc = services(programs);
  const appts = (res ?? []).map((r) => ({ ...r, color: r.color || (r.plan_key ? colorFor(r.plan_key, programs) : null) })) as ApptType[];
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Class & appointment types</h2>
        <p className="text-sm text-muted">Set up what your gym offers. Class types go on the group schedule; appointment types are booked by time slot. Plans pick which ones they include on <Link href="/admin/billing/plans" className="underline">Plans</Link>.</p>
      </div>
      <Tabs base="/admin/settings/types" active={tab} tabs={[
        { key: "classes", label: "Class types", count: classTypes(programs).length },
        { key: "appointments", label: "Appointment types", count: appts.length },
        { key: "services", label: "Services on plans", count: svc.length },
      ]} />
      {tab === "classes" && <ProgramList kind="class" items={classTypes(programs).map((p) => ({ ...p, color: colorFor(p.key, programs) }))} usage={usage} />}
      {tab === "services" && <ProgramList kind="appointment" items={svc.map((p) => ({ ...p, color: colorFor(p.key, programs) }))} usage={usage} />}
      {tab === "appointments" && <AppointmentTypes items={appts} coaches={coaches.map((c) => ({ id: c.id, name: c.name }))}
        services={svc.map((p) => ({ key: p.key, name: p.name }))} />}
    </div>
  );
}
