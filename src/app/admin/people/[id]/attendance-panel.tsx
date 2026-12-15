import Link from "@/components/link";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, Empty, ButtonLink } from "@/components/ui";
import { fmtDay, fmtTime } from "@/lib/time";
import { fmtDateTime } from "@/lib/utils";
import { FoundationsButtons, BookForPerson } from "./attendance-client";
import { CalendarCheck2, CalendarClock } from "lucide-react";

const ST: Record<string, { label: string; tone: "green" | "blue" | "yellow" | "red" | "gray" }> = {
  attended: { label: "Attended", tone: "green" }, booked: { label: "Booked", tone: "blue" }, waitlisted: { label: "Waitlist", tone: "yellow" },
  no_show: { label: "No-show", tone: "red" }, late_cancelled: { label: "Late cancel", tone: "yellow" }, cancelled: { label: "Cancelled", tone: "gray" },
};

/** Bookings (with late cancels and no-shows), visits and Foundations progress for one person. */
export async function AttendancePanel({ personId, gymId, tz, foundations, isStaff }: { personId: string; gymId: string; tz: string; foundations: string; isStaff: boolean }) {
  const supabase = await supabaseServer();
  await supabase.rpc("mark_no_shows", { p_gym: gymId });
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: bookings }, { data: checkins, count }, { data: fnd }] = await Promise.all([
    supabase.from("bookings").select("id, status, source, created_at, class_sessions!inner(id, name, starts_at, program_key)").eq("person_id", personId)
      .order("starts_at", { referencedTable: "class_sessions", ascending: false }).limit(300),
    supabase.from("check_ins").select("id, checked_in_at, method, class_name", { count: "exact" }).eq("person_id", personId).order("checked_in_at", { ascending: false }).limit(50),
    supabase.from("bookings").select("id, class_sessions!inner(program_key)").eq("person_id", personId).eq("status", "attended").eq("class_sessions.program_key", "foundations"),
  ]);
  const rows = (bookings ?? []).map((b) => ({ ...b, s: b.class_sessions as unknown as { id: string; name: string; starts_at: string } }))
    .sort((a, b) => b.s.starts_at.localeCompare(a.s.starts_at));
  const now = new Date().toISOString();
  const upcoming = rows.filter((r) => r.s.starts_at > now && ["booked", "waitlisted"].includes(r.status)).reverse();
  const past = rows.filter((r) => r.s.starts_at <= now || !["booked", "waitlisted"].includes(r.status));
  const last30 = past.filter((r) => r.s.starts_at >= since);
  const n = (st: string) => last30.filter((r) => r.status === st).length;
  const fDone = fnd?.length ?? 0;

  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <div className="lg:col-span-2 space-y-5">
        <div className="grid grid-cols-3 gap-3">
          <Card className="p-4"><p className="text-xs text-muted">Attended (30 days)</p><p className="text-3xl font-semibold mt-1">{n("attended")}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted">No-shows</p><p className={`text-3xl font-semibold mt-1 ${n("no_show") ? "text-red-700" : ""}`}>{n("no_show")}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted">Late cancels</p><p className={`text-3xl font-semibold mt-1 ${n("late_cancelled") ? "text-amber-700" : ""}`}>{n("late_cancelled")}</p></Card>
        </div>
        <Card>
          <CardHeader title="Upcoming" action={isStaff ? <span className="flex flex-wrap gap-2"><BookForPerson personId={personId} /><ButtonLink size="sm" variant="outline" href={`/admin/schedule/book?person=${personId}`} data-testid="book-appt-for"><CalendarClock size={14} />Appointment</ButtonLink></span> : undefined} />
          {upcoming.length === 0 ? <p className="px-5 pb-4 text-sm text-muted">Nothing booked.</p> : (
            <ul className="divide-y divide-line text-sm">
              {upcoming.map((r) => (
                <li key={r.id} className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <Link href={`/admin/schedule/session/${r.s.id}`} className="font-medium hover:underline">{r.s.name}</Link>
                  <span className="flex items-center gap-2 text-muted">{fmtDay(r.s.starts_at, tz)} {fmtTime(r.s.starts_at, tz)}<Badge tone={ST[r.status].tone}>{ST[r.status].label}</Badge></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Booking history" subtitle="Late cancels and no-shows are marked automatically." />
          {past.length === 0 ? <Empty icon={<CalendarCheck2 size={20} />} title="No bookings yet" /> : (
            <ul className="divide-y divide-line text-sm max-h-[480px] overflow-y-auto">
              {past.slice(0, 120).map((r) => (
                <li key={r.id} className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <Link href={`/admin/schedule/session/${r.s.id}`} className="hover:underline">{r.s.name}</Link>
                  <span className="flex items-center gap-2 text-muted">{fmtDay(r.s.starts_at, tz)} {fmtTime(r.s.starts_at, tz)}<Badge tone={ST[r.status].tone}>{ST[r.status].label}</Badge></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className="space-y-5">
        <Card className="p-5">
          <p className="font-semibold">Foundations</p>
          <p className="text-sm text-muted mt-0.5">
            {foundations === "required" ? `In progress: ${Math.min(fDone, 4)} of 4 sessions. Regular CrossFit classes unlock after 4.`
              : foundations === "complete" ? "Complete." : foundations === "exempt" ? "Exempt (marked by staff)." : "Not required (joined before Foundations was turned on, or trained here before)."}
          </p>
          {foundations === "required" && <div className="mt-3 h-2 rounded-full bg-zinc-100 overflow-hidden"><div className="h-full bg-violet-500 rounded-full" style={{ width: `${Math.min(fDone, 4) * 25}%` }} /></div>}
          {isStaff && <FoundationsButtons personId={personId} status={foundations} />}
        </Card>
        <Card>
          <CardHeader title={`${count ?? 0} visits`} />
          {(checkins ?? []).length === 0 ? <p className="px-5 pb-4 text-sm text-muted">No visits yet.</p> : (
            <ul className="divide-y divide-line text-sm max-h-[480px] overflow-y-auto">
              {checkins!.map((c) => (
                <li key={c.id} className="px-5 py-2 flex justify-between gap-2"><span>{c.class_name ?? "Visit"}</span><span className="text-muted text-xs">{fmtDateTime(c.checked_in_at, tz)} · {c.method.replace("_", " ")}</span></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
