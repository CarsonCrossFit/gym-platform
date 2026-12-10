import Link from "next/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, Tabs, Badge, Empty } from "@/components/ui";
import { StatCard, type SparkPoint } from "@/components/stat-card";
import { ensureSessions, sessionsBetween, getCoaches, coachNames, programColor, todayFor, tzOf, programName, type Session } from "@/lib/schedule";
import { addDays, weekStart, fmtYmd, fmtTime, DAY_SHORT, hhmmLabel, fmtDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ScheduleToolbar, TemplateRow, ResourceEditor, SubRequestRow, RemoveClosure } from "./client";
import { CalendarDays, ChevronLeft, ChevronRight, Ban, Users } from "lucide-react";

export const metadata = { title: "Schedule" };

type Sp = { tab?: string; w?: string; view?: string; new?: string; d?: string };
type Wk = { start: string; booked: number; attended: number; no_show: number; late: number; capacity: number };

export default async function SchedulePage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const tab = sp.tab ?? "week";
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  await ensureSessions(ctx);
  const coaches = await getCoaches(ctx);
  const programs = ctx.settings.programs.filter((p) => p.enabled && !["nutrition"].includes(p.key));

  return (
    <div>
      <PageHeader title="Schedule" subtitle="Weekly classes, bookings, waitlists and appointments."
        actions={<>
          <ScheduleToolbar programs={programs} coaches={coaches} isAdmin={isAdmin} today={todayFor(ctx)} startOpen={sp.new === "1"} />
        </>} />
      <Tabs base="/admin/schedule" active={tab} tabs={[
        { key: "week", label: "Week" },
        { key: "templates", label: "Weekly classes" },
        { key: "appointments", label: "Recovery Room & appointments" },
      ]} />
      <div className="mt-5">
        {tab === "templates" ? <Templates isAdmin={isAdmin} coaches={coaches} />
          : tab === "appointments" ? <Appointments isAdmin={isAdmin} coaches={coaches} />
          : <Week sp={sp} coaches={coaches} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
async function Week({ sp, coaches }: { sp: Sp; coaches: Awaited<ReturnType<typeof getCoaches>> }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const today = todayFor(ctx);
  const start = weekStart(sp.w && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) ? sp.w : today);
  const end = addDays(start, 7);
  await supabase.rpc("mark_no_shows", { p_gym: ctx.gymId });
  const [sessions, { data: closures }, { data: subs }, { data: series }, { data: flagged }] = await Promise.all([
    sessionsBetween(ctx, start, end, { includeCancelled: true }),
    supabase.from("closures").select("day, reason").eq("gym_id", ctx.gymId).gte("day", start).lt("day", end),
    supabase.from("sub_requests").select("id, note, created_at, coach_person_id, class_sessions!inner(id, name, starts_at, local_date)").eq("gym_id", ctx.gymId).eq("status", "open").order("created_at"),
    supabase.rpc("schedule_series", { p_gym: ctx.gymId }),
    sp.view && ["no_show", "late_cancelled", "waitlisted"].includes(sp.view)
      ? supabase.from("bookings").select("id, status, person_id, people(first_name, last_name), class_sessions!inner(id, name, starts_at, local_date)")
          .eq("gym_id", ctx.gymId).eq("status", sp.view).gte("class_sessions.local_date", start).lt("class_sessions.local_date", end).limit(100)
      : Promise.resolve({ data: null }),
  ]);
  const wk = (series ?? []) as Wk[];
  const thisWk = wk.find((w) => w.start === start);
  const spark = (k: keyof Wk, fmt = (n: number) => String(n)): SparkPoint[] => wk.map((w) => ({ label: `Week of ${fmtYmd(w.start, { month: "short", day: "numeric" })}`, value: Number(w[k]), display: fmt(Number(w[k])) }));
  const fill = wk.map((w) => ({ label: `Week of ${fmtYmd(w.start, { month: "short", day: "numeric" })}`, value: w.capacity ? Math.round((w.booked / w.capacity) * 100) : 0, display: `${w.capacity ? Math.round((w.booked / w.capacity) * 100) : 0}%` }));
  const live = sessions.filter((s) => s.status === "scheduled");
  const cap = live.reduce((a, s) => a + s.capacity, 0), booked = live.reduce((a, s) => a + s.booked_count, 0);
  const waiting = live.reduce((a, s) => a + s.waitlist_count, 0);
  const base = `/admin/schedule?w=${start}`;
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const closed = new Map((closures ?? []).map((c) => [c.day, c.reason]));
  // phones show one day at a time (picked from a strip of 7); tablets and computers show the whole week
  const pick = sp.d && days.includes(sp.d) ? sp.d : days.includes(today) ? today : days[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/schedule?w=${addDays(start, -7)}`} className="h-9 w-9 grid place-items-center rounded-lg border border-line bg-surface hover:bg-bg" aria-label="Previous week"><ChevronLeft size={18} /></Link>
        <Link href={`/admin/schedule?w=${addDays(start, 7)}`} className="h-9 w-9 grid place-items-center rounded-lg border border-line bg-surface hover:bg-bg" aria-label="Next week"><ChevronRight size={18} /></Link>
        <p className="font-semibold ml-1">{fmtYmd(start, { month: "short", day: "numeric" })} – {fmtYmd(addDays(start, 6), { month: "short", day: "numeric", year: "numeric" })}</p>
        {start !== weekStart(today) && <Link href="/admin/schedule" className="text-sm text-brand-strong font-medium ml-2">This week</Link>}
      </div>

      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4 [&>*]:w-[14rem] [&>*]:shrink-0 sm:[&>*]:w-auto">
        <StatCard label="Spots booked" value={cap ? `${Math.round((booked / cap) * 100)}%` : "—"} hint={`${booked} of ${cap} spots this week`}
          href={base} spark={fill} sparkLabel="Spots booked, last 12 weeks" />
        <StatCard label="On waitlists" value={waiting} hint={waiting ? "They move up automatically" : "Nobody waiting"}
          href={`${base}&view=waitlisted`} cta="See who's waiting" />
        <StatCard label="No-shows" value={thisWk?.no_show ?? 0} hint="Not checked in 15 min after start" tone={(thisWk?.no_show ?? 0) > 0 ? "down" : undefined}
          href={`${base}&view=no_show`} spark={spark("no_show")} sparkLabel="No-shows per week" cta="See the list" />
        <StatCard label="Late cancels" value={thisWk?.late ?? 0} hint="Cancelled inside the cutoff"
          href={`${base}&view=late_cancelled`} spark={spark("late")} sparkLabel="Late cancels per week" cta="See the list" />
      </div>

      {(subs?.length ?? 0) > 0 && (
        <Card>
          <div className="px-5 pt-4 pb-2"><p className="font-semibold">Coaches asking for a sub</p></div>
          <ul className="divide-y divide-line">
            {subs!.map((r) => {
              const s = r.class_sessions as unknown as { id: string; name: string; starts_at: string };
              return <SubRequestRow key={r.id} id={r.id} coaches={coaches.filter((c) => c.id !== r.coach_person_id)}
                title={`${s.name} · ${fmtDay(s.starts_at, tz)} ${fmtTime(s.starts_at, tz)}`}
                who={`${coachNames(r.coach_person_id ? [r.coach_person_id] : [], coaches, false) || "A coach"}${r.note ? `: “${r.note}”` : ""}`} href={`/admin/schedule/session/${s.id}`} />;
            })}
          </ul>
        </Card>
      )}

      {flagged && (
        <Card>
          <div className="px-5 pt-4 pb-2 flex items-center justify-between">
            <p className="font-semibold">{{ no_show: "No-shows", late_cancelled: "Late cancels", waitlisted: "Waiting for a spot" }[sp.view!]} this week</p>
            <Link href={base} className="text-sm text-muted">Close</Link>
          </div>
          {flagged.length === 0 ? <p className="px-5 pb-4 text-sm text-muted">None this week.</p> : (
            <ul className="divide-y divide-line">
              {flagged.map((b) => {
                const p = b.people as unknown as { first_name: string; last_name: string };
                const s = b.class_sessions as unknown as { id: string; name: string; starts_at: string };
                return (
                  <li key={b.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-sm">
                    <Link href={`/admin/people/${b.person_id}`} className="font-medium hover:underline">{p.first_name} {p.last_name}</Link>
                    <Link href={`/admin/schedule/session/${s.id}`} className="text-muted hover:text-ink">{s.name} · {fmtDay(s.starts_at, tz)} {fmtTime(s.starts_at, tz)}</Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {sessions.length === 0 ? (
        <Card><Empty icon={<CalendarDays size={22} />} title="No classes this week yet"
          body="Use “Add weekly classes” above: pick a program, tick the days, type the times (like 5, 6, 12, 5:30pm) and you're done. They repeat every week." /></Card>
      ) : (
        <>
        <nav aria-label="Pick a day" data-testid="day-strip" className="md:hidden -mx-4 px-4 grid grid-cols-7 gap-1">
          {days.map((d, i) => (
            <Link key={d} href={`${base}${sp.view ? `&view=${sp.view}` : ""}&d=${d}`} replace scroll={false} aria-current={d === pick ? "date" : undefined}
              className={cn("min-h-12 rounded-xl grid place-items-center text-center leading-tight border",
                d === pick ? "bg-ink text-white border-ink" : "bg-surface border-line", d === today && d !== pick && "text-brand-strong border-brand/40")}>
              <span className="text-[13px] font-medium">{DAY_SHORT[i].slice(0, 2)}</span>
              <span className="text-[13px] tabular-nums">{fmtYmd(d, { day: "numeric" })}</span>
            </Link>
          ))}
        </nav>
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
          {days.map((d, i) => {
            const list = sessions.filter((s) => s.local_date === d);
            const isToday = d === today;
            return (
              <div key={d} className={cn("rounded-2xl border border-line bg-surface/60 p-2 min-h-24", isToday && "ring-2 ring-brand/40", d !== pick && "max-md:hidden")}>
                <div className="px-1.5 pb-2 flex items-baseline justify-between">
                  <p className={cn("text-sm font-semibold", isToday && "text-brand-strong")}>{DAY_SHORT[i]} <span className="font-normal text-muted">{fmtYmd(d, { day: "numeric" })}</span></p>
                  {isToday && <span className="text-xs font-medium text-brand-strong">Today</span>}
                </div>
                {closed.has(d) && (
                  <div className="mb-2 rounded-xl bg-red-50 text-red-800 px-2 py-1.5 text-xs">
                    <p className="font-semibold flex items-center gap-1"><Ban size={12} />Closed</p>
                    <p>{closed.get(d)}</p>
                    <RemoveClosure day={d} />
                  </div>
                )}
                <div className="space-y-1.5">
                  {list.map((s) => <SessionChip key={s.id} s={s} tz={tz} coaches={coaches} />)}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}

function SessionChip({ s, tz, coaches }: { s: Session; tz: string; coaches: Awaited<ReturnType<typeof getCoaches>> }) {
  const pct = Math.min(100, Math.round((s.booked_count / s.capacity) * 100));
  const off = s.status === "cancelled";
  return (
    <Link href={`/admin/schedule/session/${s.id}`}
      className={cn("block rounded-xl border border-line bg-surface px-2.5 py-2 hover:border-zinc-300 transition", off && "opacity-55")}
      style={{ borderLeft: `3px solid ${programColor(s.program_key)}` }}>
      <p className={cn("text-xs font-semibold tabular-nums", off && "line-through")}>{fmtTime(s.starts_at, tz)}</p>
      <p className={cn("text-xs font-medium leading-tight", off && "line-through")}>{s.name}</p>
      {off ? <p className="text-xs text-red-700 mt-0.5">Cancelled</p> : <>
        <p className="text-xs text-muted truncate">{coachNames(s.coach_ids, coaches) || "No coach"}</p>
        <div className="mt-1.5 flex items-center gap-1.5">
          <div className="h-1.5 flex-1 rounded-full bg-zinc-100 overflow-hidden"><div className="h-full rounded-full bg-ink/70" style={{ width: `${pct}%` }} /></div>
          <span className="text-xs tabular-nums text-muted flex items-center gap-0.5"><Users size={10} />{s.booked_count}/{s.capacity}</span>
        </div>
        {s.waitlist_count > 0 && <p className="text-xs mt-1 font-medium text-amber-800">{s.waitlist_count} waiting</p>}
      </>}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
async function Templates({ isAdmin, coaches }: { isAdmin: boolean; coaches: Awaited<ReturnType<typeof getCoaches>> }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data } = await supabase.from("class_templates").select("*").eq("gym_id", ctx.gymId).eq("is_active", true).order("weekday").order("start_time");
  const rows = data ?? [];
  if (!rows.length) return <Card><Empty icon={<CalendarDays size={22} />} title="No weekly classes yet" body="Add your regular class times once; the schedule repeats every week and stays open for booking 7 days ahead." /></Card>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">These repeat every week. Edits carry over to upcoming dates (except dates you changed by hand). To move a class to another day, remove it and add it on the new day.</p>
      {[1, 2, 3, 4, 5, 6, 7].map((d) => {
        const list = rows.filter((r) => r.weekday === d);
        if (!list.length) return null;
        return (
          <Card key={d}>
            <div className="px-5 pt-4 pb-2 flex items-center justify-between">
              <p className="font-semibold">{["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][d]}</p>
              <p className="text-xs text-muted">{list.length} class{list.length === 1 ? "" : "es"}</p>
            </div>
            <ul className="divide-y divide-line">
              {list.map((t) => (
                <TemplateRow key={t.id} t={{ ...t, start_label: hhmmLabel(t.start_time.slice(0, 5)) }} color={programColor(t.program_key)}
                  program={programName(ctx, t.program_key)} coachLabel={coachNames(t.coach_ids, coaches) || "No coach"} coaches={coaches} isAdmin={isAdmin} />
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
async function Appointments({ isAdmin, coaches }: { isAdmin: boolean; coaches: Awaited<ReturnType<typeof getCoaches>> }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const [{ data: resources }, { data: appts }] = await Promise.all([
    supabase.from("resources").select("*").eq("gym_id", ctx.gymId).order("sort_order").order("name"),
    supabase.from("appointments").select("id, starts_at, ends_at, status, kind, person_id, resource_id, people(first_name, last_name), resources(name)")
      .eq("gym_id", ctx.gymId).eq("status", "booked").gte("ends_at", new Date().toISOString()).order("starts_at").limit(60),
  ]);
  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-5 items-start">
      <Card>
        <div className="px-5 pt-4 pb-2"><p className="font-semibold">Coming up</p><p className="text-sm text-muted">Recovery Room, personal training and intro sessions.</p></div>
        {!appts?.length ? <p className="px-5 pb-5 text-sm text-muted">Nothing booked yet. Members book from the app under Schedule → Recovery Room &amp; appointments.</p> : (
          <ul className="divide-y divide-line">
            {appts.map((a) => {
              const p = a.people as unknown as { first_name: string; last_name: string };
              const r = a.resources as unknown as { name: string };
              return (
                <li key={a.id} className="px-5 py-2.5 flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 tabular-nums text-muted">{fmtDay(a.starts_at, tz)}<br />{fmtTime(a.starts_at, tz)}</span>
                  <span className="flex-1"><Link href={`/admin/people/${a.person_id}`} className="font-medium hover:underline">{p.first_name} {p.last_name}</Link><br /><span className="text-muted">{r.name}</span></span>
                  <Badge tone={a.kind === "recovery" ? "yellow" : a.kind === "intro" ? "blue" : "violet"}>{a.kind === "recovery" ? "Recovery" : a.kind === "intro" ? "Intro" : "PT"}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <div className="space-y-3">
        {(resources ?? []).map((r) => <ResourceEditor key={r.id} r={r} coaches={coaches} isAdmin={isAdmin} />)}
        {isAdmin && <ResourceEditor r={null} coaches={coaches} isAdmin />}
      </div>
    </div>
  );
}
