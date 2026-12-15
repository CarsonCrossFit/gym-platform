import { notFound } from "next/navigation";
import { requireContext, DESK } from "@/lib/context";
import { loadRoster } from "@/lib/roster";
import { getCoaches, coachNames, programColor, programName, tzOf } from "@/lib/schedule";
import { fmtDay, fmtTime, localDate } from "@/lib/time";
import { PageHeader, Card, Badge } from "@/components/ui";
import { Roster } from "@/components/roster";
import { SessionEditor } from "./editor";
import { SetCrumb } from "@/components/breadcrumbs";

export const metadata = { title: "Class" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(DESK);
  const { id } = await params;
  const data = await loadRoster(ctx, id);
  if (!data) notFound();
  const { session: s, rows } = data;
  const tz = tzOf(ctx);
  const coaches = await getCoaches(ctx);
  const started = new Date(s.starts_at) < new Date();
  const mins = Math.round((new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 60000);
  return (
    <div>
      <SetCrumb id={id} label={`${s.name} · ${fmtDay(s.starts_at, tz)} ${fmtTime(s.starts_at, tz)}`} />
      <PageHeader
        title={<span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: programColor(s.program_key, ctx.settings.programs) }} />{s.name}</span>}
        subtitle={`${fmtDay(s.starts_at, tz)} · ${fmtTime(s.starts_at, tz)}–${fmtTime(s.ends_at, tz)} · ${coachNames(s.coach_ids, coaches, false) || "No coach"}`} />
      {s.status === "cancelled" && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"><b>Cancelled.</b> {s.cancel_reason}</div>}
      <div className="grid lg:grid-cols-[1fr_320px] 2xl:grid-cols-[1fr_400px] gap-5 items-start">
        <Roster sessionId={s.id} rows={rows} profileBase="/admin/people" canWaive started={started} />
        <div className="space-y-3">
          <Card className="p-4 grid grid-cols-3 text-center">
            <div><p className="text-2xl font-semibold">{s.booked_count}</p><p className="text-xs text-muted">booked</p></div>
            <div><p className="text-2xl font-semibold">{s.capacity - s.booked_count > 0 ? s.capacity - s.booked_count : 0}</p><p className="text-xs text-muted">open</p></div>
            <div><p className="text-2xl font-semibold">{s.waitlist_count}</p><p className="text-xs text-muted">waiting</p></div>
          </Card>
          <Card className="p-4 text-sm space-y-1">
            <p><span className="text-muted">Program:</span> {programName(ctx, s.program_key)}</p>
            {s.room && <p><span className="text-muted">Room:</span> {s.room}</p>}
            {s.note && <p><span className="text-muted">Note:</span> {s.note}</p>}
            {s.is_modified && s.template_id && <Badge tone="gray">Changed by hand for this date</Badge>}
          </Card>
          <SessionEditor s={{ id: s.id, capacity: s.capacity, coach_ids: s.coach_ids, note: s.note ?? "", room: s.room ?? "", name: s.name, status: s.status,
            date: localDate(s.starts_at, tz), time: fmtTime(s.starts_at, tz), duration: mins, booked: s.booked_count + s.waitlist_count }} coaches={coaches} />
        </div>
      </div>
    </div>
  );
}
