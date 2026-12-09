import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { tzOf } from "@/lib/schedule";
import { fmtDay, fmtTime } from "@/lib/time";
import { Card } from "@/components/ui";
import { CancelAppointment } from "./cancel";
import { Flame, Dumbbell, Handshake, ChevronRight, CalendarPlus } from "lucide-react";

export const metadata = { title: "Book" };
const ICON = { recovery: Flame, pt: Dumbbell, intro: Handshake } as const;

export default async function Book() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const { me, family } = await myFamily(ctx);
  const isMember = me && !["lead", "former", "cancelled"].includes(me.status);
  const [{ data: resources }, { data: upcoming }] = await Promise.all([
    supabase.from("resources").select("id, kind, name, description, slot_minutes").eq("gym_id", ctx.gymId).eq("is_active", true).order("sort_order"),
    family.length ? supabase.from("appointments").select("id, starts_at, person_id, resources(name)").in("person_id", family.map((f) => f.id)).eq("status", "booked").gte("starts_at", new Date().toISOString()).order("starts_at") : Promise.resolve({ data: [] }),
  ]);
  const list = (resources ?? []).filter((r) => isMember ? r.kind !== "intro" : r.kind === "intro");
  return (
    <div className="space-y-5">
      <Link href="/app/schedule" className="text-sm text-muted">← Schedule</Link>
      <h1 className="text-2xl font-bold tracking-tight">{isMember ? "Recovery Room & appointments" : "Book an intro"}</h1>
      {(upcoming?.length ?? 0) > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Your bookings</h2>
          <Card><ul className="divide-y divide-line">
            {upcoming!.map((a) => (
              <li key={a.id} className="px-4 py-3 flex items-center gap-3">
                <div className="flex-1"><p className="font-medium">{(a.resources as unknown as { name: string }).name}</p><p className="text-sm text-muted">{fmtDay(a.starts_at, tz)} · {fmtTime(a.starts_at, tz)}{family.length > 1 ? ` · ${family.find((f) => f.id === a.person_id)?.first_name}` : ""}</p></div>
                <a href={`/api/ics/appointment/${a.id}`} className="h-10 w-10 grid place-items-center rounded-xl border border-line" aria-label="Add to calendar"><CalendarPlus size={16} /></a>
                <CancelAppointment id={a.id} />
              </li>
            ))}
          </ul></Card>
        </section>
      )}
      <div className="space-y-2">
        {list.length === 0 && <p className="text-sm text-muted">Nothing to book here yet.</p>}
        {list.map((r) => {
          const Icon = ICON[r.kind as keyof typeof ICON] ?? Flame;
          return (
            <Link key={r.id} href={`/app/book/${r.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 active:scale-[.99] transition">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand-strong"><Icon size={20} /></div>
              <div className="flex-1"><p className="font-semibold">{r.name}</p><p className="text-sm text-muted">{r.description || `${r.slot_minutes} minutes`}</p></div>
              <ChevronRight className="text-muted" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
