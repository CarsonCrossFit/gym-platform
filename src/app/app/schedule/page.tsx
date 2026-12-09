import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { ensureSessions, bookableDays, tzOf, todayFor, getCoaches, coachNames, programColor, rule, SESSION_COLS, type Session } from "@/lib/schedule";
import { fmtYmd } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ClassList, type ClassItem } from "./client";
import { Sparkles, ChevronRight } from "lucide-react";

export const metadata = { title: "Schedule" };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ d?: string; program?: string; for?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  await ensureSessions(ctx);
  const days = bookableDays(ctx);
  const day = sp.d && days.includes(sp.d) ? sp.d : days[0];
  const { me, family } = await myFamily(ctx);
  const who = family.find((f) => f.id === sp.for) ?? family[0] ?? null;

  const [{ data: sess }, coaches, { data: resources }] = await Promise.all([
    supabase.from("class_sessions").select(SESSION_COLS).eq("gym_id", ctx.gymId).eq("local_date", day).order("starts_at"),
    getCoaches(ctx),
    supabase.from("resources").select("id").eq("gym_id", ctx.gymId).eq("is_active", true).limit(1),
  ]);
  const all = ((sess ?? []) as Session[]).filter((s) => new Date(s.ends_at) > new Date());
  const programKeys = [...new Set(all.map((s) => s.program_key))];
  const program = sp.program && (programKeys.includes(sp.program) || sp.program === "foundations") ? sp.program : null;
  const list = program ? all.filter((s) => s.program_key === program) : all;
  const { data: mine } = who && list.length
    ? await supabase.from("bookings").select("id, session_id, status, waitlisted_at").eq("person_id", who.id).in("session_id", list.map((s) => s.id))
    : { data: [] };
  const positions = new Map<string, number>();
  for (const b of (mine ?? []).filter((x) => x.status === "waitlisted")) {
    const { data: n } = await supabase.rpc("waitlist_position", { p_booking: b.id });
    positions.set(b.id, Number(n) || 1);
  }
  const byS = new Map((mine ?? []).map((b) => [b.session_id, b]));
  const cutoffH = rule(ctx, "cancel_cutoff_hours", 2);
  const items: ClassItem[] = list.map((s) => {
    const b = byS.get(s.id);
    return {
      id: s.id, name: s.name, starts_at: s.starts_at, ends_at: s.ends_at, color: programColor(s.program_key), coach: coachNames(s.coach_ids, coaches),
      room: s.room, note: s.note, capacity: s.capacity, booked: s.booked_count, waiting: s.waitlist_count, cancelled: s.status === "cancelled", cancel_reason: s.cancel_reason,
      booking: b && ["booked", "waitlisted", "attended"].includes(b.status) ? { id: b.id, status: b.status, position: positions.get(b.id) ?? null } : null,
      lateAt: new Date(new Date(s.starts_at).getTime() - cutoffH * 3600000).toISOString(),
      ...ageInfo(s.min_age ?? null, s.max_age ?? null, who, s.local_date),
    };
  });
  const q = (o: Record<string, string | null | undefined>) => {
    const u = new URLSearchParams();
    const m = { d: day, program, for: who && family.length > 1 ? who.id : null, ...o };
    for (const [k, v] of Object.entries(m)) if (v) u.set(k, v);
    return `/app/schedule?${u}`;
  };
  const isMember = me && !["lead", "former", "cancelled"].includes(me.status);
  const today = todayFor(ctx);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>

      {who?.isMe && me?.foundations_status === "required" && (
        <Link href={q({ program: "foundations" })} className="block rounded-2xl border border-violet-200 bg-violet-50 p-4">
          <p className="font-semibold text-violet-950 flex items-center gap-2"><Sparkles size={18} />Start with Foundations</p>
          <p className="text-sm text-violet-900/80">4 short sessions that teach the basics. Then every class is open to you. Tap to see the times.</p>
        </Link>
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

      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-1 scrollbar-none" role="tablist" aria-label="Day">
        {days.map((d) => (
          <Link key={d} href={q({ d })} role="tab" aria-selected={d === day}
            className={cn("w-[52px] shrink-0 rounded-2xl border py-2 text-center", d === day ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>
            <span className="block text-[11px] font-medium opacity-80">{d === today ? "Today" : fmtYmd(d, { weekday: "short" })}</span>
            <span className="block text-lg font-bold leading-tight">{fmtYmd(d, { day: "numeric" })}</span>
          </Link>
        ))}
      </div>

      {programKeys.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 scrollbar-none">
          <Link href={q({ program: null })} className={cn("h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border", !program ? "bg-ink text-white border-ink" : "border-line bg-surface")}>All</Link>
          {programKeys.map((k) => (
            <Link key={k} href={q({ program: k })} className={cn("h-8 px-3 shrink-0 rounded-full text-sm grid place-items-center border gap-1.5 inline-flex items-center", program === k ? "bg-ink text-white border-ink" : "border-line bg-surface")}>
              <span className="h-2 w-2 rounded-full" style={{ background: programColor(k) }} />{ctx.settings.programs.find((p) => p.key === k)?.name ?? k}
            </Link>
          ))}
        </div>
      )}

      {who ? <ClassList items={items} personId={who.id} personName={who.isMe ? null : who.first_name} tz={tz} /> : <p className="text-sm text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</p>}

      {(resources?.length ?? 0) > 0 && (
        <Link href="/app/book" className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4">
          <div className="flex-1"><p className="font-semibold">{isMember ? "Recovery Room & appointments" : "Book an intro"}</p><p className="text-sm text-muted">{isMember ? "Sauna, compression boots, personal training" : "Meet a coach, try a workout, no pressure"}</p></div>
          <ChevronRight className="text-muted" />
        </Link>
      )}
    </div>
  );
}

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
