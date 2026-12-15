import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, STAFF, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { loadRoster } from "@/lib/roster";
import { getCoaches, coachNames, tzOf, programColor } from "@/lib/schedule";
import { fmtTime, fmtDay } from "@/lib/time";
import { Roster } from "@/components/roster";
import { SubRequest } from "./sub-request";
import { Dumbbell, MonitorSmartphone } from "lucide-react";
import { SetCrumb } from "@/components/breadcrumbs";

export const metadata = { title: "Class roster" };

export default async function CoachClass({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(STAFF);
  const { id } = await params;
  const data = await loadRoster(ctx, id);
  if (!data) notFound();
  const { session: s, rows } = data;
  const tz = tzOf(ctx);
  const coaches = await getCoaches(ctx);
  const supabase = await supabaseServer();
  const { data: sub } = await supabase.from("sub_requests").select("id, status, coach_person_id").eq("session_id", s.id).eq("status", "open").maybeSingle();
  const mine = !!ctx.personId && s.coach_ids.includes(ctx.personId);
  const lift = ctx.settings.contact.lift_check_url;
  return (
    <div className="space-y-3">
      <SetCrumb id={id} label={`${s.name} · ${fmtTime(s.starts_at, tz)}`} />
      <div className="flex items-start gap-2.5">
        <span className="mt-2 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: programColor(s.program_key, ctx.settings.programs) }} />
        <div className="flex-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold leading-tight">{s.name} · {fmtTime(s.starts_at, tz)}</h1>
          <p className="text-sm text-muted truncate">{fmtDay(s.starts_at, tz)} · {coachNames(s.coach_ids, coaches, false) || "No coach"}{s.room ? ` · ${s.room}` : ""}</p>
        </div>
      </div>
      {s.status === "cancelled" && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"><b>Cancelled.</b> {s.cancel_reason}</div>}
      {s.note && <p className="rounded-xl bg-brand-soft text-brand-strong px-4 py-2.5 text-sm">{s.note}</p>}
      <Roster sessionId={s.id} rows={rows} profileBase="/coach/members" canWaive={DESK.includes(ctx.role)} started={new Date(s.starts_at) < new Date()} />
      <div className="grid grid-cols-2 gap-2">
        {mine && new Date(s.starts_at) > new Date() && <SubRequest sessionId={s.id} openId={sub?.coach_person_id === ctx.personId ? sub!.id : null} />}
        <Link href={`/class-kiosk?s=${s.id}&d=${s.local_date}`} data-testid="class-open-kiosk" className="h-12 rounded-lg border border-line bg-surface flex items-center justify-center gap-2 font-medium"><MonitorSmartphone size={18} />Open on kiosk</Link>
        {lift && <a href={lift} target="_blank" rel="noreferrer" className="h-12 rounded-lg border border-line bg-surface flex items-center justify-center gap-2 font-medium"><Dumbbell size={18} />Lift Check</a>}
      </div>
    </div>
  );
}
