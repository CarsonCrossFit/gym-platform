import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Card, Badge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { FileSignature, CalendarPlus, Dumbbell, Flame, ChevronRight, Sparkles, QrCode, Bell, Gift, ShoppingBag, Cake, PartyPopper, Salad } from "lucide-react";
import { Avatar } from "@/components/ui";
import { localDate } from "@/lib/time";
import { sectionLabel, workoutPrograms, type Section } from "@/lib/workouts";
import { tzOf } from "@/lib/schedule";
import { fmtDay, fmtTime } from "@/lib/time";
import { DismissNotes } from "./dismiss-notes";
import { InstallHint } from "./install-hint";
import { liveAnnouncements } from "@/lib/announcements";
import { Megaphone, Trophy } from "lucide-react";
import { liveChallenges, standings } from "@/lib/challenges";
import { AppTour } from "./app-tour";

export default async function MemberHome() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { me, family } = await myFamily(ctx);
  const needs = family.filter((f) => f.waiver !== "current");
  const { count: visits30 } = me ? await supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("person_id", me.id).gte("checked_in_at", new Date(Date.now() - 30 * 86400000).toISOString()) : { count: 0 };
  const { count: total } = me ? await supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("person_id", me.id) : { count: 0 };
  const { data: lastVisit } = me ? await supabase.from("check_ins").select("checked_in_at, class_name").eq("person_id", me.id).order("checked_in_at", { ascending: false }).limit(1).maybeSingle() : { data: null };
  const programs = ctx.settings.programs.filter((p) => p.enabled || p.coming_soon);
  const lift = ctx.settings.contact.lift_check_url;
  const isMember = me && !["lead", "former", "cancelled"].includes(me.status);
  const { data: pastDue } = me ? await supabase.from("memberships").select("id, booking_locked").eq("person_id", me.id).eq("status", "past_due").limit(1).maybeSingle() : { data: null };
  const tz = tzOf(ctx);
  const today = localDate(new Date(), tz);
  const wPrograms = workoutPrograms(ctx.settings.programs).map((p) => p.key);
  const [{ data: todays }, { data: shout }, anns, live] = await Promise.all([
    supabase.from("workouts").select("id, program_key, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("day", today),
    supabase.rpc("member_shoutouts", { p_gym: ctx.gymId }),
    liveAnnouncements(ctx.gymId, today, "app"),
    liveChallenges(ctx.gymId, today),
  ]);
  const chals = await Promise.all(live.slice(0, 3).map(async (c) => {
    const rows = await standings(c.id);
    const mine = rows.find((r) => r.me) ?? null;
    return { c, mine, rank: mine ? rows.filter((r) => r.points > mine.points).length + 1 : 0 };
  }));
  const wod = (todays ?? []).sort((a, b) => wPrograms.indexOf(a.program_key) - wPrograms.indexOf(b.program_key))[0];
  const wodPart = wod ? ((wod.sections as Section[]).find((x) => x.kind === "wod") ?? (wod.sections as Section[])[0]) : null;
  const shouts = ((shout ?? []) as { kind: string; name: string; photo: string | null; text: string }[]).slice(0, 5);
  const storeOn = ctx.settings.rules.store_app_enabled !== false;
  const nutrition = ctx.settings.programs.find((p) => p.key === "nutrition");
  const famIds = family.map((f) => f.id);
  const [{ data: nextUp }, { data: notes }] = famIds.length ? await Promise.all([
    supabase.from("bookings").select("id, status, person_id, class_sessions!inner(name, starts_at, ends_at, status)").in("person_id", famIds).in("status", ["booked", "waitlisted"])
      .gte("class_sessions.ends_at", new Date().toISOString()).limit(40),
    supabase.from("notifications").select("id, title, body, url, created_at").in("person_id", famIds).is("read_at", null).gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(3),
  ]) : [{ data: [] }, { data: [] }];
  const upcoming = (nextUp ?? []).map((b) => ({ ...b, s: b.class_sessions as unknown as { name: string; starts_at: string; status: string } }))
    .filter((b) => b.s.status === "scheduled").sort((a, b) => a.s.starts_at.localeCompare(b.s.starts_at)).slice(0, 3);

  return (
    <div className="space-y-5">
      {isMember && <AppTour name={me?.preferred_name || me?.first_name || ""} />}
      <div>
        <p className="text-sm text-muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })}</p>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[28px] leading-tight font-black tracking-tight">Hi {me?.preferred_name || me?.first_name || "there"}!</h1>
          {me && <Link href="/app/checkin" className="h-10 px-3 rounded-xl border border-line bg-surface text-sm font-semibold inline-flex items-center gap-1.5"><QrCode size={16} />Check in</Link>}
        </div>
      </div>

      {anns.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-4 space-y-3" data-testid="app-announcements">
          {anns.map((a) => (
            <div key={a.id} className="flex gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-strong"><Megaphone size={18} /></div>
              <div className="min-w-0"><p className="font-semibold">{a.title}</p>{a.body && <p className="text-sm text-muted whitespace-pre-line">{a.body}</p>}</div>
            </div>
          ))}
        </section>
      )}

      {(notes?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
          {notes!.map((n) => (
            <Link key={n.id} href={n.url || "/app/schedule"} className="flex gap-3">
              <Bell size={18} className="text-emerald-700 shrink-0 mt-0.5" />
              <span><span className="block font-semibold text-emerald-950">{n.title}</span><span className="block text-sm text-emerald-900/85">{n.body}</span></span>
            </Link>
          ))}
          <DismissNotes />
        </div>
      )}

      {upcoming.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Coming up</h2>
          <Card><ul className="divide-y divide-line">
            {upcoming.map((b) => (
              <li key={b.id}>
                <Link href="/app/schedule" className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1">
                    <p className="font-semibold">{b.s.name}{family.length > 1 ? <span className="font-normal text-muted"> · {family.find((f) => f.id === b.person_id)?.first_name}</span> : null}</p>
                    <p className="text-sm text-muted">{fmtDay(b.s.starts_at, tz)} · {fmtTime(b.s.starts_at, tz)}</p>
                  </div>
                  {b.status === "waitlisted" ? <Badge tone="yellow">Waitlist</Badge> : <Badge tone="green">Booked</Badge>}
                </Link>
              </li>
            ))}
          </ul></Card>
        </section>
      )}

      {pastDue && (
        <Link href="/app/membership" className="block rounded-2xl border border-red-200 bg-red-50 p-4 active:scale-[.99] transition">
          <p className="font-semibold text-red-900">Your last payment didn&apos;t go through</p>
          <p className="text-sm text-red-900/80 mt-0.5">{pastDue.booking_locked ? "Booking is paused until it's fixed. " : ""}Tap to update your card. It takes a minute.</p>
        </Link>
      )}

      {needs.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-amber-700"><FileSignature size={20} /></div>
            <div className="flex-1">
              <p className="font-semibold text-amber-950">{needs.length === 1 && needs[0].isMe ? "Please sign the waiver" : "Waivers to sign"}</p>
              <p className="text-sm text-amber-900">You&apos;ll need this before booking classes. It takes about a minute.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {needs.map((n) => (
                  <Link key={n.id} href={`/sign/${n.id}?back=/app`} className="h-10 px-4 rounded-xl bg-ink text-white text-sm font-semibold inline-flex items-center">Sign{n.isMe ? "" : ` for ${n.first_name}`}</Link>
                ))}
              </div>
            </div>
          </div>
        </Card>
      )}

      <Link href="/app/stats" className="grid grid-cols-2 gap-3" data-tour="stats" aria-label="My stats">
        <Card className="p-4">
          <Flame size={20} className="text-brand" />
          <p className="mt-2 text-3xl font-black">{visits30 ?? 0}</p>
          <p className="text-xs text-muted">visits in the last 30 days</p>
        </Card>
        <Card className="p-4">
          <Sparkles size={20} className="text-brand" />
          <p className="mt-2 text-3xl font-black">{total ?? 0}</p>
          <p className="text-xs text-muted">total classes{lastVisit ? ` · last ${fmtDate(lastVisit.checked_in_at)}` : ""}</p>
        </Card>
        <p className="col-span-2 -mt-1 text-xs text-muted text-right">Streak, calendar and PR charts in <span className="text-brand-strong font-semibold">My stats</span> ›</p>
      </Link>

      <Link href={isMember ? "/app/schedule" : "/app/book"} className="block">
        <div className="rounded-2xl bg-brand text-brand-fg p-5 flex items-center gap-4 shadow-sm active:scale-[.99] transition">
          <CalendarPlus size={28} />
          <div className="flex-1">
            <p className="text-lg font-bold">{isMember ? "Book a class" : "Book an intro"}</p>
            <p className="text-sm opacity-85">{isMember ? "See this week's schedule" : "Meet a coach, try a workout, no pressure"}</p>
          </div>
          <ChevronRight />
        </div>
      </Link>

      <Link href="/app/workout" className="block" data-tour="workout">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-white"><Dumbbell size={20} /></div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold">Today&apos;s workout{wod?.benchmark ? ` · ${wod.benchmark}` : ""}</p>
              <p className="text-sm text-muted truncate">{wodPart ? `${sectionLabel(wodPart)}: ${wodPart.body.split("\n").slice(0, 2).join(" · ")}` : "Not posted yet. Log scores and see your PRs here."}</p>
            </div>
            <ChevronRight className="text-muted" />
          </div>
        </Card>
      </Link>

      {chals.length > 0 && (
        <Link href="/app/challenges" className="block" data-testid="home-challenge">
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-100 text-amber-700"><Trophy size={20} /></div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{chals[0].c.name}</p>
                <p className="text-sm text-muted truncate">{chals[0].mine ? `You're #${chals[0].rank} with ${chals[0].mine.points} point${chals[0].mine.points === 1 ? "" : "s"}` : chals[0].c.everyone ? "Everyone's in. Come to class to score points." : "Tap to join"}{chals.length > 1 ? ` · +${chals.length - 1} more` : ""}</p>
              </div>
              <ChevronRight className="text-muted" />
            </div>
          </Card>
        </Link>
      )}

      {shouts.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Shout-outs</h2>
          <Card><ul className="divide-y divide-line">
            {shouts.map((x, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={x.name} src={x.photo} size={32} />
                <span className="flex-1 text-sm font-medium">{x.text}</span>
                {x.kind === "birthday" ? <Cake size={18} className="text-pink-500" /> : <PartyPopper size={18} className="text-amber-500" />}
              </li>
            ))}
          </ul></Card>
        </section>
      )}

      {lift && (
        <a href={lift} target="_blank" rel="noreferrer" className="block">
          <Card className="p-4 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-white"><Dumbbell size={20} /></div>
            <div className="flex-1"><p className="font-semibold">Lift Check</p><p className="text-sm text-muted">Film a lift, get instant form feedback</p></div>
            <ChevronRight className="text-muted" />
          </Card>
        </a>
      )}

      {isMember && storeOn && (
        <Link href="/app/store" className="block">
          <Card className="p-4 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand-strong"><ShoppingBag size={20} /></div>
            <div className="flex-1"><p className="font-semibold">Store</p><p className="text-sm text-muted">Shirts, drinks and gear. Pay at pickup or put it on your account.</p></div>
            <ChevronRight className="text-muted" />
          </Card>
        </Link>
      )}

      {nutrition?.coming_soon && (
        <Card className="p-4 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Salad size={20} /></div>
          <div className="flex-1"><p className="font-semibold">Nutrition coaching</p><p className="text-sm text-muted">A new nutrition program is on the way.</p></div>
          <Badge tone="violet">Coming soon</Badge>
        </Card>
      )}

      {isMember && me && (
        <Link href="/app/refer" className="block">
          <Card className="p-4 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand-strong"><Gift size={20} /></div>
            <div className="flex-1"><p className="font-semibold">Bring a friend</p><p className="text-sm text-muted">Share your link. You both win when they join.</p></div>
            <ChevronRight className="text-muted" />
          </Card>
        </Link>
      )}

      <section>
        <h2 className="font-semibold mb-2">Programs</h2>
        <div className="grid grid-cols-2 gap-2">
          {programs.map((p) => (
            <Card key={p.key} className="p-3.5">
              <p className="font-medium text-sm">{p.name}</p>
              {p.coming_soon ? <Badge tone="violet" className="mt-1">Coming soon</Badge> : <p className="text-xs text-muted mt-0.5">Available</p>}
            </Card>
          ))}
        </div>
      </section>
      <InstallHint />
    </div>
  );
}
