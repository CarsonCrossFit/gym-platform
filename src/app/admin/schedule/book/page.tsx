import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { tzOf, todayFor } from "@/lib/schedule";
import { addDays, fmtYmd } from "@/lib/time";
import { cn } from "@/lib/utils";
import { colorFor, BOOKING_SHORT, asBooking } from "@/lib/event-types";
import { PageHeader, Card } from "@/components/ui";
import { SlotPicker } from "@/app/app/book/[id]/slots";
import { PersonPick } from "./person-pick";

export const metadata = { title: "Book an appointment" };

/** Front desk books any appointment type for someone (including "Staff books it" types members can't see). */
export default async function DeskBook({ searchParams }: { searchParams: Promise<{ type?: string; person?: string; d?: string }> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const today = todayFor(ctx);
  const days = Array.from({ length: 15 }, (_, i) => addDays(today, i));
  const day = sp.d && days.includes(sp.d) ? sp.d : today;
  const [{ data: types }, { data: person }] = await Promise.all([
    supabase.from("resources").select("id, name, color, plan_key, booking, slot_minutes").eq("gym_id", ctx.gymId).eq("is_active", true).order("sort_order").order("name"),
    sp.person ? supabase.from("people").select("id, first_name, last_name, status").eq("gym_id", ctx.gymId).eq("id", sp.person).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const type = (types ?? []).find((t) => t.id === sp.type) ?? null;
  const q = (o: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries({ type: type?.id ?? null, person: person?.id ?? null, d: day, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/admin/schedule/book?${p}`;
  };
  const { data: slots } = type ? await supabase.rpc("appointment_slots", { p_resource: type.id, p_day: day }) : { data: null };
  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Book an appointment" subtitle="Pick the type, the person and a time. Staff can book any type, including ones only the desk books." />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">1. Type</h2>
        {!types?.length && <p className="text-sm text-muted">No appointment types yet. Add them under <Link className="underline" href="/admin/settings/types?tab=appointments">Settings</Link>.</p>}
        <div className="flex flex-wrap gap-2" data-testid="desk-types">
          {(types ?? []).map((t) => {
            const color = t.color || (t.plan_key ? colorFor(t.plan_key, ctx.settings.programs) : "#64748b");
            return (
              <Link key={t.id} href={q({ type: t.id })} aria-current={t.id === type?.id ? "true" : undefined}
                className={cn("min-h-11 inline-flex items-center gap-2 rounded-full border px-3.5 text-sm font-medium", t.id === type?.id ? "border-ink bg-ink text-white" : "border-line bg-surface hover:bg-subtle")}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{t.name}
                <span className={cn("text-xs", t.id === type?.id ? "text-white/70" : "text-muted")}>{t.slot_minutes} min · {BOOKING_SHORT[asBooking(t.booking)]}</span>
              </Link>
            );
          })}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">2. Person</h2>
        <PersonPick selected={person ? { id: person.id, name: `${person.first_name} ${person.last_name}`, status: person.status } : null} hrefBase={q({ person: null })} />
      </section>
      {type && person && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">3. Time</h2>
          <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-1 scrollbar-none">
            {days.map((d) => (
              <Link key={d} href={q({ d })} className={cn("w-[52px] shrink-0 rounded-2xl border py-2 text-center", d === day ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>
                <span className="block text-xs font-medium">{d === today ? "Today" : fmtYmd(d, { weekday: "short" })}</span>
                <span className="block text-lg font-bold leading-tight">{fmtYmd(d, { day: "numeric" })}</span>
              </Link>
            ))}
          </div>
          <Card className="p-4">
            <SlotPicker resourceId={type.id} personId={person.id} name={`${type.name} for ${person.first_name}`} tz={tz}
              slots={(slots ?? []) as { starts_at: string; available: boolean; reason: string | null }[]}
              doneText={`Booked ${person.first_name} for ${type.name}. It's on Schedule > Appointments.`} />
          </Card>
        </section>
      )}
    </div>
  );
}
