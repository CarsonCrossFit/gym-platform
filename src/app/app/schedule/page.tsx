import Link from "@/components/link";
import { memberCanSee, asBooking } from "@/lib/event-types";
import { requireContext } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { ensureSessions, bookableDays, tzOf, todayFor, getCoaches, coachNames, programColor, rule, SESSION_COLS, type Session } from "@/lib/schedule";
import { fmtYmd, addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ClassList, ClassSearch, DayStrip, type ClassItem, type Going } from "./client";
import { Sparkles, ChevronRight } from "lucide-react";

export const metadata = { title: "Schedule" };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ d?: string; program?: string; for?: string; q?: string; t?: string; all?: string; c?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const days = bookableDays(ctx);
  // Past days are open too (look back at classes, who went and the workout), up to a year back.
  const today0 = days[0];
  const oldest = addDays(today0, -365);
  const day = sp.d && (days.includes(sp.d) || (/^\d{4}-\d{2}-\d{2}$/.test(sp.d) && sp.d >= oldest && sp.d < today0)) ? sp.d : today0;
  // strip: the last 7 days + the bookable days; an older picked day gets its own week in front
  const strip = [...(day < addDays(today0, -7) ? Array.from({ length: 7 }, (_, i) => addDays(day, i - 3)) : []),
    ...Array.from({ length: 7 }, (_, i) => addDays(today0, i - 7)), ...days];

  // Search looks through every bookable day; otherwise one day at a time.
  const text = (sp.q ?? "").trim().toLowerCase().slice(0, 60);
  const when = TIMES.find((t) => t.key === sp.t) ?? null;
  const searching = !!text;
  const base = supabase.from("class_sessions").select(SESSION_COLS).eq("gym_id", ctx.gymId);
  const [{ me, family }, [{ data: sess }, coaches, { data: resources }]] = await Promise.all([
    myFamily(ctx),
    Promise.all([
      ensureSessions(ctx).then(() => (searching ? base.in("local_date", days) : base.eq("local_date", day)).order("starts_at")),
      getCoaches(ctx),
      supabase.from("resources").select("id, name, booking").eq("gym_id", ctx.gymId).eq("is_active", true).order("sort_order"),
    ]),
  ]);
  const who = family.find((f) => f.id === sp.for) ?? family[0] ?? null;
  // a day's finished classes stay on the list (greyed, no Book); a search only lists ones still to come
  const all = ((sess ?? []) as Session[]).filter((s) => !searching || new Date(s.ends_at) > new Date());
  const programKeys = [...new Set(all.map((s) => s.program_key))];
  const program = sp.program && (programKeys.includes(sp.program) || sp.program === "foundations") ? sp.program : null;
  const progName = (k: string) => ctx.settings.programs.find((p) => p.key === k)?.name ?? k;
  const hourOf = (at: string) => Number(new Date(at).toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }));
  const list = all.filter((s) => (!program || s.program_key === program)
    && (!when || (hourOf(s.starts_at) >= when.from && hourOf(s.starts_at) < when.to))
    && (!text || [s.name, progName(s.program_key), coachNames(s.coach_ids, coaches), s.room ?? ""].join(" ").toLowerCase().includes(text)));
  // everything about the classes on screen in one trip
  const dates = [...new Set(list.map((s) => s.local_date))];
  const ids = list.map((s) => s.id);
  const rosterOn = ctx.settings.rules.show_class_roster !== false && list.length > 0;
  // a new member who must start with Foundations gets the next Foundations times (staff looking at the app don't)
  const needsFoundations = ctx.role === "member" && !!who?.isMe && me?.foundations_status === "required" && ctx.settings.rules.foundations_required !== false;
  const [{ data: mine }, { data: rows }, { data: plansOf }, { data: feels }, { data: fnd }] = await Promise.all([
    who && list.length ? supabase.from("bookings").select("id, session_id, status, waitlisted_at").eq("person_id", who.id).in("session_id", ids) : Promise.resolve({ data: [] }),
    // Who's going: first name + last initial of everyone booked, when the gym allows it. Read with the server key because
    // members can't read other people's bookings; limited to this gym's sessions on screen and to names only.
    rosterOn ? supabaseAdmin().from("bookings").select("session_id, person_id, people(first_name, last_name, photo_url)")
      .eq("gym_id", ctx.gymId).in("session_id", ids).in("status", ["booked", "attended"]).order("created_at") : Promise.resolve({ data: [] }),
    // Programs this person's membership covers (same rule as booking: no programs ticked = everything except Recovery and PT).
    // No current membership = no block here; booking explains what to buy.
    // (server key: members can't read staff-only plans, but this is their own family's membership)
    who ? supabaseAdmin().from("memberships").select("status, plans(kind, allowed_programs)").eq("person_id", who.id).eq("gym_id", ctx.gymId).in("status", ["active", "past_due", "frozen"]) : Promise.resolve({ data: [] }),
    // "How are you feeling" check-ins already sent for the class days on screen (one per day)
    who && dates.length ? supabase.from("wellness_checkins").select("on_date, energy, sleep, soreness, note, pain").eq("person_id", who.id).in("on_date", dates) : Promise.resolve({ data: [] }),
    needsFoundations ? supabase.from("class_sessions").select("id, local_date, starts_at, booked_count, capacity").eq("gym_id", ctx.gymId).eq("program_key", "foundations")
      .eq("status", "scheduled").in("local_date", days).gt("starts_at", new Date().toISOString()).order("starts_at").limit(3) : Promise.resolve({ data: [] }),
  ]);
  const positions = new Map<string, number>();
  await Promise.all((mine ?? []).filter((x) => x.status === "waitlisted").map(async (b) => {
    const { data: n } = await supabase.rpc("waitlist_position", { p_booking: b.id });
    positions.set(b.id, Number(n) || 1);
  }));
  const byS = new Map((mine ?? []).map((b) => [b.session_id, b]));
  const going = new Map<string, Going[]>();
  for (const r of (rows ?? []) as unknown as { session_id: string; person_id: string; people: { first_name: string | null; last_name: string | null; photo_url: string | null } | null }[]) {
    const p = r.people; if (!p) continue;
    const first = (p.first_name ?? "").trim(), last = (p.last_name ?? "").trim();
    const g = going.get(r.session_id) ?? [];
    g.push({ id: r.person_id, name: [first, last ? `${last[0]}.` : ""].filter(Boolean).join(" ") || "Member", initials: ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "?", photo: p.photo_url, me: me?.id === r.person_id });
    going.set(r.session_id, g);
  }
  const live = ((plansOf ?? []) as unknown as { plans: { kind: string; allowed_programs: string[] | null } | null }[]).map((m) => m.plans).filter((p) => p && p.kind !== "addon") as { allowed_programs: string[] | null }[];
  const covers = (k: string) => !live.length || live.some((p) => (p.allowed_programs ?? []).length ? p.allowed_programs!.includes(k) : !["recovery", "pt"].includes(k));
  const planBlock = (k: string) => covers(k) ? null : `Not included in ${who?.isMe ? "your" : `${who?.first_name}'s`} membership. Ask the front desk about adding ${progName(k)}.`;
  const feelBy = new Map((feels ?? []).map((f) => [f.on_date as string, { energy: f.energy, sleep: f.sleep, soreness: f.soreness, note: f.note ?? "", pain: (f.pain ?? []) as string[] }]));
  const cutoffH = rule(ctx, "cancel_cutoff_hours", 2);
  const closesMin = rule(ctx, "booking_closes_minutes_before", 0);
  const items: ClassItem[] = list.map((s) => {
    const b = byS.get(s.id);
    return {
      id: s.id, name: s.name, starts_at: s.starts_at, ends_at: s.ends_at, color: programColor(s.program_key, ctx.settings.programs), coach: coachNames(s.coach_ids, coaches),
      room: s.room, note: s.note, capacity: s.capacity, booked: s.booked_count, waiting: s.waitlist_count, cancelled: s.status === "cancelled", cancel_reason: s.cancel_reason,
      going: rosterOn ? going.get(s.id) ?? [] : undefined,
      booking: b && ["booked", "waitlisted", "attended"].includes(b.status) ? { id: b.id, status: b.status, position: positions.get(b.id) ?? null } : null,
      closesAt: new Date(new Date(s.starts_at).getTime() - closesMin * 60000).toISOString(),
      lateAt: new Date(new Date(s.starts_at).getTime() - cutoffH * 3600000).toISOString(),
      ...ageInfo(s.min_age ?? null, s.max_age ?? null, who, s.local_date),
      planBlock: planBlock(s.program_key),
      workoutHref: s.local_date <= todayFor(ctx) ? `/app/workout?day=${s.local_date}&program=${s.program_key}` : null,
      day: s.local_date, feel: feelBy.get(s.local_date) ?? null,
      dayLabel: searching ? (s.local_date === todayFor(ctx) ? "Today" : fmtYmd(s.local_date, { weekday: "long", month: "short", day: "numeric" })) : undefined,
    };
  });
  // Classes this person can't take (e.g. a kids' class for an adult) stay out of the way unless asked for.
  const hideOthers = !program && !sp.all;
  const shown = hideOthers ? items.filter((i) => (!i.ageBlock && !i.planBlock) || i.booking) : items;
  const hiddenCount = items.length - shown.length;
  const hiddenPlan = hideOthers ? items.filter((i) => i.planBlock && !i.ageBlock && !i.booking).length : 0;
  const q = (o: Record<string, string | null | undefined>) => {
    const u = new URLSearchParams();
    const m = { d: day, program, for: who && family.length > 1 ? who.id : null, q: sp.q?.trim() || null, t: when?.key ?? null, ...o };
    for (const [k, v] of Object.entries(m)) if (v) u.set(k, v);
    return `/app/schedule?${u}`;
  };
  const isMember = me && !["lead", "former", "cancelled"].includes(me.status);
  const bookable = ((resources ?? []) as { id: string; name: string; booking: string }[]).filter((r) => memberCanSee(asBooking(r.booking), !!isMember));
  const today = todayFor(ctx);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>

      <ClassSearch initial={sp.q ?? ""} />

      {needsFoundations && program !== "foundations" && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4" data-testid="foundations-banner">
          <p className="font-semibold text-violet-950 flex items-center gap-2"><Sparkles size={18} />Start with Foundations</p>
          <p className="text-sm text-violet-900/80">Short coached sessions that teach the basics. After that, every class is open to you.</p>
          {(fnd ?? []).length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {(fnd ?? []).map((f) => (
                <Link key={f.id} href={q({ d: f.local_date, program: "foundations", q: null, t: null, c: f.id })} data-foundations={f.id}
                  className="inline-flex min-h-11 items-center gap-1 rounded-full border border-violet-300 bg-white px-3.5 text-sm font-medium text-violet-950">
                  {fmtYmd(f.local_date, { weekday: "short", month: "short", day: "numeric" })} · {new Date(f.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}
                  {f.booked_count >= f.capacity ? " · full" : ""}<ChevronRight size={14} aria-hidden />
                </Link>
              ))}
            </div>
          ) : (
            <Link href="/app/messages" className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-violet-950 underline">No Foundations times this week yet. Message us to set one up<ChevronRight size={14} aria-hidden /></Link>
          )}
        </div>
      )}

      {family.length > 1 && (
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 scrollbar-none" role="group" aria-label="Booking for">
          {family.map((f) => (
            <Link key={f.id} href={q({ for: f.id })} className={cn("h-9 px-3.5 shrink-0 rounded-full border text-sm font-medium grid place-items-center", who?.id === f.id ? "bg-ink text-white border-ink" : "border-line bg-surface")}>
              {f.isMe ? "Me" : f.first_name}
            </Link>
          ))}
        </div>
      )}

      {!searching && <DayStrip today={today} day={day} oldest={oldest} newest={days[days.length - 1]}
        days={strip.map((d) => ({ d, href: q({ d }), top: d === today ? "Today" : fmtYmd(d, { weekday: "short" }), num: fmtYmd(d, { day: "numeric" }), month: d === strip[0] || d.endsWith("-01") ? fmtYmd(d, { month: "short" }) : null }))}
        hrefFor={q({ d: "DAY" })} />}

      {/* One row of filters: time of day, then program */}
      <div className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 scrollbar-none" data-testid="class-filters">
        {TIMES.map((t) => (
          <Link key={t.key} href={q({ t: when?.key === t.key ? null : t.key })} aria-pressed={when?.key === t.key} data-time={t.key}
            className={cn("h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border", when?.key === t.key ? "bg-ink text-white border-ink" : "border-line bg-surface")}>{t.label}</Link>
        ))}
        {programKeys.length > 1 && <>
          <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />
          <Link href={q({ program: null })} className={cn("h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border", !program ? "bg-ink text-white border-ink" : "border-line bg-surface")}>All</Link>
          {programKeys.map((k) => (
            <Link key={k} href={q({ program: k })} className={cn("h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border gap-1.5 inline-flex items-center", program === k ? "bg-ink text-white border-ink" : "border-line bg-surface")}>
              <span className="h-2 w-2 rounded-full" style={{ background: programColor(k, ctx.settings.programs) }} />{progName(k)}
            </Link>
          ))}
        </>}
      </div>

      {searching && <p className="text-sm text-muted" role="status">{shown.length ? `${shown.length} class${shown.length === 1 ? "" : "es"} matching “${sp.q?.trim()}” in the next ${days.length} days` : `No classes match “${sp.q?.trim()}” in the next ${days.length} days.`}</p>}

      {who ? <ClassList items={shown} focus={sp.c ?? null} personId={who.id} personName={who.isMe ? null : who.first_name} tz={tz} empty={searching ? null : when ? "No classes at that time of day. Try another time or day." : undefined} /> : <p className="text-sm text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</p>}

      {hiddenCount > 0 && (
        <Link href={q({ all: "1" })} className="block text-center text-sm font-medium text-muted underline underline-offset-2 py-2">
          Show {hiddenCount} class{hiddenCount === 1 ? "" : "es"} {hiddenPlan === hiddenCount ? "not in your membership" : hiddenPlan ? "for other ages or not in your membership" : "for other ages"}
        </Link>
      )}

      {bookable.length > 0 && (
        <Link href="/app/book" className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4" data-testid="appointments-link">
          <div className="flex-1 min-w-0"><p className="font-semibold">{isMember ? "Appointments" : "Book an intro"}</p><p className="text-sm text-muted truncate">{isMember ? bookable.slice(0, 3).map((r) => r.name).join(", ") + (bookable.length > 3 ? "…" : "") : "Meet a coach, try a workout, no pressure"}</p></div>
          <ChevronRight className="text-muted" />
        </Link>
      )}
    </div>
  );
}

const TIMES = [
  { key: "am", label: "Morning", from: 0, to: 11 },
  { key: "mid", label: "Midday", from: 11, to: 16 },
  { key: "pm", label: "Evening", from: 16, to: 24 },
];

/** "Ages 7–11" label, and why this person can't book (their age on the class day), if they can't. */
function ageInfo(min: number | null, max: number | null, who: { first_name: string; birthday: string | null; isMe: boolean } | null, day: string) {
  if (min == null && max == null) return { ages: null, ageBlock: null };
  const ages = min != null && max != null ? `Ages ${min}–${max}` : min != null ? `Ages ${min}+` : `Up to age ${max}`;
  if (!who) return { ages, ageBlock: null };
  if (!who.birthday) return { ages, ageBlock: null };   // booking explains and links to Account to add the birthday
  const [by, bm, bd] = who.birthday.split("-").map(Number), [y, m, d] = day.split("-").map(Number);
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  if ((min != null && age < min) || (max != null && age > max)) return { ages, ageBlock: `${who.isMe ? "You're" : `${who.first_name} is`} ${age}. This class is for ${ages.toLowerCase()}.` };
  return { ages, ageBlock: null };
}
