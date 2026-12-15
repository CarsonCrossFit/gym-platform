import Link from "@/components/link";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Avatar, Badge, RiskDot } from "@/components/ui";
import { relDays, cn } from "@/lib/utils";
import { memberFlags } from "@/lib/flags";
import { ensureSessions, sessionsBetween, todayFor, tzOf, programColor, getCoaches, coachNames, type Session } from "@/lib/schedule";
import { addDays, fmtTime, fmtYmd, fmtDay } from "@/lib/time";
import { CoverButton } from "./cover-button";
import { StatCard } from "@/components/stat-card";
import { ChevronRight, Users, MonitorSmartphone } from "lucide-react";
import { ShowMore } from "@/components/show-more";

export default async function CoachToday({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireContext(STAFF);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const today = todayFor(ctx);
  await ensureSessions(ctx);
  const [{ data: me }, week, coaches, { data: subs }, { data: atRisk }, { data: newbies }] = await Promise.all([
    ctx.personId ? supabase.from("people").select("first_name").eq("id", ctx.personId).single() : Promise.resolve({ data: null }),
    sessionsBetween(ctx, today, addDays(today, 7)),
    getCoaches(ctx),
    supabase.from("sub_requests").select("id, coach_person_id, note, class_sessions!inner(id, name, starts_at)").eq("gym_id", ctx.gymId).eq("status", "open").gte("class_sessions.starts_at", new Date().toISOString()),
    supabase.from("people").select("id, first_name, last_name, photo_url, risk, last_visit_at, status, birthday, joined_on, injury_note").eq("gym_id", ctx.gymId).in("risk", ["yellow", "red"]).in("status", ["active", "trial", "past_due"]).is("archived_at", null).order("last_visit_at").limit(10),
    supabase.from("people").select("id, first_name, last_name, photo_url, risk, last_visit_at, status, birthday, joined_on, injury_note").eq("gym_id", ctx.gymId).gte("joined_on", addDays(today, -30)).is("archived_at", null).not("tags", "cs", "{staff}").limit(10),
  ]);
  const { data: pulse } = await supabase.rpc("coach_metrics", { p_gym: ctx.gymId });
  const mine = (s: Session) => !!ctx.personId && s.coach_ids.includes(ctx.personId);
  const hasMine = week.some(mine);
  const showAll = sp.all === "1" || !hasMine;
  const list = week.filter((s) => showAll || mine(s));
  const todays = list.filter((s) => s.local_date === today && new Date(s.ends_at) > new Date(Date.now() - 2 * 3600000));
  const later = list.filter((s) => s.local_date !== today);
  const openSubs = (subs ?? []).filter((r) => r.coach_person_id !== ctx.personId);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted">{fmtYmd(today, { weekday: "long", month: "long", day: "numeric" })}</p>
        <h1 className="text-2xl font-bold tracking-tight">Hey {me?.first_name ?? "coach"} 👋</h1>
      </div>

      <Link href="/class-kiosk" data-testid="open-class-kiosk" className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-soft text-brand-strong"><MonitorSmartphone size={20} aria-hidden /></span>
        <span className="flex-1 min-w-0"><span className="block font-semibold">Class kiosk</span><span className="block text-sm text-muted">For the tablet: check people in, enter scores, see who&apos;s here</span></span>
      </Link>

      {hasMine && (
        <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 text-sm font-medium w-fit">
          <Link href="/coach" className={cn("px-3 h-8 grid place-items-center rounded-lg", !showAll && "bg-surface ")}>My classes</Link>
          <Link href="/coach?all=1" className={cn("px-3 h-8 grid place-items-center rounded-lg", showAll && "bg-surface ")}>All classes</Link>
        </div>
      )}

      {openSubs.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Can you cover?</h2>
          <Card><ul className="divide-y divide-line">
            {openSubs.map((r) => {
              const s = r.class_sessions as unknown as { id: string; name: string; starts_at: string };
              return (
                <li key={r.id} className="px-4 py-3 flex items-center gap-3">
                  <div className="flex-1"><p className="font-medium">{s.name} · {fmtTime(s.starts_at, tz)}</p><p className="text-xs text-muted">{fmtDay(s.starts_at, tz)} · {coachNames(r.coach_person_id ? [r.coach_person_id] : [], coaches) || "A coach"} needs a sub{r.note ? `: ${r.note}` : ""}</p></div>
                  <CoverButton id={r.id} />
                </li>
              );
            })}
          </ul></Card>
        </section>
      )}

      <section>
        <h2 className="font-semibold mb-2">Today</h2>
        {todays.length === 0 ? <Card className="p-4 text-sm text-muted">{showAll ? "No more classes today." : "You're not coaching today."}</Card> : (
          <div className="space-y-2">{todays.map((s) => <ClassCard key={s.id} s={s} tz={tz} color={programColor(s.program_key, ctx.settings.programs)} coach={coachNames(s.coach_ids, coaches)} big />)}</div>
        )}
      </section>

      {later.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">This week</h2>
          <Card className="overflow-hidden"><ShowMore as="div" className="divide-y divide-line" first={3} step={10} noun="classes">{later.slice(0, 30).map((s) => <ClassCard key={s.id} s={s} tz={tz} color={programColor(s.program_key, ctx.settings.programs)} coach={coachNames(s.coach_ids, coaches)} day flat />)}</ShowMore></Card>
        </section>
      )}

      {pulse && <Pulse m={pulse as CoachPulse} />}

      <PeopleSection title="Reach out to" subtitle="Members who've slipped. A quick text goes a long way." people={atRisk ?? []} />
      <PeopleSection title="New members (first 30 days)" subtitle="Say hi by name and check how they're settling in." people={newbies ?? []} />
    </div>
  );
}

function ClassCard({ s, tz, color, coach, big, day, flat }: { s: Session; tz: string; color: string; coach: string; big?: boolean; day?: boolean; flat?: boolean }) {
  const now = Date.now(), live = new Date(s.starts_at).getTime() - 15 * 60000 < now && new Date(s.ends_at).getTime() > now;
  return (
    <Link href={`/coach/class/${s.id}`} className="block">
      <Card className={cn("flex items-center gap-3 px-4 transition", big ? "py-4" : "py-2.5", flat && "rounded-none border-0 hover:bg-subtle")} style={{ borderLeft: `4px solid ${color}` }}>
        <div className="w-24 max-sm:w-auto max-sm:min-w-[4.5rem] shrink-0">
          {day && <p className="text-xs text-muted whitespace-nowrap">{fmtYmd(s.local_date, { weekday: "short", month: "short", day: "numeric" })}</p>}
          <p className={cn("font-semibold tabular-nums whitespace-nowrap", big && "text-lg")}>{fmtTime(s.starts_at, tz)}</p>
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{s.name} {live && <Badge tone="green" className="ml-1">Now</Badge>}</p>
          <p className="text-xs text-muted truncate">{coach || "No coach"}{s.room ? ` · ${s.room}` : ""}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-semibold tabular-nums flex items-center gap-1 justify-end whitespace-nowrap"><Users size={14} />{s.booked_count}/{s.capacity}</p>
          {s.waitlist_count > 0 && <p className="text-xs text-amber-800">{s.waitlist_count} waiting</p>}
          {s.attended_count > 0 && <p className="text-xs text-emerald-700">{s.attended_count} in</p>}
        </div>
        <ChevronRight size={18} className="text-muted shrink-0 max-sm:hidden" />
      </Card>
    </Link>
  );
}

type P = { id: string; first_name: string; last_name: string; photo_url: string | null; risk: string; last_visit_at: string | null; status: string; birthday: string | null; joined_on: string | null; injury_note: string | null };
function PeopleSection({ title, subtitle, people }: { title: string; subtitle: string; people: P[] }) {
  return (
    <section>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-muted mb-2">{subtitle}</p>
      <Card>
        {people.length === 0 ? <p className="p-4 text-sm text-muted">Nobody right now.</p> : (
          <ShowMore className="divide-y divide-line" first={3} step={10} noun="people">
            {people.map((p) => (
              <li key={p.id}>
                <Link href={`/coach/members/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
                  <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={42} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium flex items-center gap-2">{p.first_name} {p.last_name}{["active", "trial", "past_due"].includes(p.status) && <RiskDot risk={p.risk} />}</p>
                    <p className="text-xs text-muted">Last visit {relDays(p.last_visit_at).toLowerCase()}</p>
                    <div className="mt-1 flex flex-wrap gap-1">{memberFlags(p).slice(0, 3).map((f) => <Badge key={f.label} tone={f.tone}>{f.label}</Badge>)}</div>
                  </div>
                  <ChevronRight size={18} className="text-muted" />
                </Link>
              </li>
            ))}
          </ShowMore>
        )}
      </Card>
    </section>
  );
}

type CoachPulse = {
  members: number; members_change: number; members_change_pct: number | null; visits_week: number; visits_last_week_same_point: number;
  visits_series: { start: string; n: number }[]; fill_rate_14d: number | null; booked_rate_14d: number | null; yellow: number; red: number;
  joins_30: number; cancels_30: number; churn_last_month: number | null;
};

/** How the gym is doing, in counts and percentages only (coaches never see dollar amounts). */
function Pulse({ m }: { m: CoachPulse }) {
  const wk = (d: string) => `Week of ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  const vDiff = m.visits_week - m.visits_last_week_same_point;
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  return (
    <section>
      <h2 className="font-semibold">How the gym is doing</h2>
      <p className="text-sm text-muted mb-2">Counts and percentages only.</p>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 [&>*]:w-[13rem] [&>*]:shrink-0 sm:[&>*]:w-auto" data-testid="coach-pulse">
        <StatCard label="Members" value={m.members} hint={`${sign(m.members_change)} vs 30 days ago`} tone={m.members_change > 0 ? "up" : m.members_change < 0 ? "down" : undefined} />
        <StatCard label="Visits this week" value={m.visits_week} hint={`${sign(vDiff)} vs this point last week`} tone={vDiff > 0 ? "up" : vDiff < 0 ? "down" : undefined}
          spark={m.visits_series?.map((p) => ({ label: wk(p.start), value: Number(p.n), display: `${p.n} visits` }))} sparkLabel="Visits per week" />
        <StatCard label="Classes full" value={m.fill_rate_14d == null ? "—" : `${Math.round(m.fill_rate_14d)}%`} hint="Spots used, last 14 days" />
        <StatCard label="Joined / left" value={`${m.joins_30} / ${m.cancels_30}`} hint={`Last 30 days${m.churn_last_month != null ? ` · ${m.churn_last_month}% churn last month` : ""}`} />
      </div>
    </section>
  );
}
