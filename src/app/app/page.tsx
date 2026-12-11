import Link from "next/link";
import { coveredPrograms, PROGRAM_BLURB } from "@/lib/program-access";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, buttonClass } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { FileSignature, CalendarPlus, CalendarDays, Dumbbell, Flame, ChevronRight, Sparkles, QrCode, Bell, Gift, ShoppingBag, Cake, PartyPopper, Salad } from "lucide-react";
import { Avatar } from "@/components/ui";
import { localDate } from "@/lib/time";
import { sectionLabel, formatLine, workoutPrograms, type Section } from "@/lib/workouts";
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
  const tz = tzOf(ctx);
  const today = localDate(new Date(), tz);
  const wPrograms = workoutPrograms(ctx.settings.programs).map((p) => p.key);
  const famIds = family.map((f) => f.id);
  const none = Promise.resolve({ data: null, count: 0 });
  // everything on Home in one trip (they used to load one after another)
  const [{ count: visits30 }, { count: total }, { data: lastVisit }, covered, { data: pastDue }, { data: todays }, { data: shout }, anns, live, { data: nextUp }, { data: notes }] = await Promise.all([
    me ? supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("person_id", me.id).gte("checked_in_at", new Date(Date.now() - 30 * 86400000).toISOString()) : none,
    me ? supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("person_id", me.id) : none,
    me ? supabase.from("check_ins").select("checked_in_at, class_name").eq("person_id", me.id).order("checked_in_at", { ascending: false }).limit(1).maybeSingle() : none,
    // "Add to your training": programs their membership doesn't include yet, plus ones coming soon (Foundations is onboarding, not an add-on)
    coveredPrograms(ctx.gymId, me?.id ?? null, ctx.settings.programs.map((p) => p.key)),
    me ? supabase.from("memberships").select("id, booking_locked").eq("person_id", me.id).eq("status", "past_due").limit(1).maybeSingle() : none,
    supabase.from("workouts").select("id, program_key, title, sections, benchmark").eq("gym_id", ctx.gymId).eq("day", today),
    supabase.rpc("member_shoutouts", { p_gym: ctx.gymId }),
    liveAnnouncements(ctx.gymId, today, "app"),
    liveChallenges(ctx.gymId, today),
    famIds.length ? supabase.from("bookings").select("id, status, person_id, class_sessions!inner(name, starts_at, ends_at, status)").in("person_id", famIds).in("status", ["booked", "waitlisted"])
      .gte("class_sessions.ends_at", new Date().toISOString()).limit(40) : Promise.resolve({ data: [] }),
    famIds.length ? supabase.from("notifications").select("id, title, body, url, created_at").in("person_id", famIds).is("read_at", null).gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(3) : Promise.resolve({ data: [] }),
  ]);
  const programs = ctx.settings.programs.filter((p) => p.key !== "foundations" && (p.coming_soon || (p.enabled && !covered?.has(p.key))));
  const lift = ctx.settings.contact.lift_check_url;
  const isMember = me && !["lead", "former", "cancelled"].includes(me.status);
  const chals = await Promise.all(live.slice(0, 3).map(async (c) => {
    const rows = await standings(c.id);
    const mine = rows.find((r) => r.me) ?? null;
    return { c, mine, rank: mine ? rows.filter((r) => r.points > mine.points).length + 1 : 0 };
  }));
  const wod = (todays ?? []).sort((a, b) => wPrograms.indexOf(a.program_key) - wPrograms.indexOf(b.program_key))[0];
  // every part that has something written in it, warm-up to cool-down, up to 4
  const parts = wod ? (wod.sections as Section[]).filter((x) => x.body?.trim()).slice(0, 4) : [];
  const shouts = ((shout ?? []) as { kind: string; name: string; photo: string | null; text: string }[]).slice(0, 5);
  const storeOn = ctx.settings.rules.store_app_enabled !== false;
  const nutrition = ctx.settings.programs.find((p) => p.key === "nutrition");
  const upcoming = (nextUp ?? []).map((b) => ({ ...b, s: b.class_sessions as unknown as { name: string; starts_at: string; status: string } }))
    .filter((b) => b.s.status === "scheduled").sort((a, b) => a.s.starts_at.localeCompare(b.s.starts_at));

  const next = upcoming[0];
  const b = (x: (typeof upcoming)[number]) => `${x.s.name}${family.length > 1 ? ` · ${family.find((f) => f.id === x.person_id)?.first_name ?? ""}` : ""}`;
  const name = me?.preferred_name || me?.first_name || "there";
  // quick links scroll sideways in one row, so Home fits one phone screen
  const quick = [
    isMember && storeOn ? { href: "/app/store", icon: ShoppingBag, label: "Store", sub: "Shirts, drinks, gear" } : null,
    isMember && me ? { href: "/app/refer", icon: Gift, label: "Bring a friend", sub: "You both win" } : null,
    lift ? { href: lift, icon: Dumbbell, label: "Lift Check", sub: "Form feedback", external: true } : null,
    { href: "/app/stats", icon: Sparkles, label: "My stats", sub: "Streak and PRs" },
  ].filter(Boolean) as { href: string; icon: typeof Gift; label: string; sub: string; external?: boolean }[];

  return (
    <div className="space-y-3">
      {isMember && <AppTour name={me?.preferred_name || me?.first_name || ""} />}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl leading-tight font-semibold truncate">Hi {name}!</h1>
          <Link href="/app/stats" data-tour="stats" aria-label="My stats" className="text-sm text-muted inline-flex items-center gap-1 min-h-0">
            <Flame size={14} className="text-brand-strong" aria-hidden />{visits30 ?? 0} visit{visits30 === 1 ? "" : "s"} in 30 days · {total ?? 0} total{lastVisit ? ` · last ${fmtDate(lastVisit.checked_in_at)}` : ""}
          </Link>
        </div>
        {me && <Link href="/app/checkin" className={buttonClass("secondary", "md", "shrink-0")}><QrCode size={16} aria-hidden />Check in</Link>}
      </div>

      <InstallHint />

      {anns.length > 0 && (
        <section className="rounded-xl bg-brand-soft p-3 space-y-2" data-testid="app-announcements">
          {anns.map((a) => (
            <details key={a.id} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 min-h-0 [&::-webkit-details-marker]:hidden">
                <Megaphone size={16} className="shrink-0 text-brand-strong" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{a.title}</span>
                {a.body && <ChevronRight size={16} className="shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />}
              </summary>
              {a.body && <p className="mt-1 pl-6 text-sm text-muted whitespace-pre-line">{a.body}</p>}
            </details>
          ))}
        </section>
      )}

      {(notes?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
          {notes!.map((n) => (
            <Link key={n.id} href={n.url || "/app/schedule"} className="flex gap-3">
              <Bell size={18} className="text-emerald-700 shrink-0 mt-0.5" />
              <span><span className="block font-semibold text-emerald-950">{n.title}</span><span className="block text-sm text-emerald-900/85">{n.body}</span></span>
            </Link>
          ))}
          <DismissNotes />
        </div>
      )}

      {pastDue && (
        <Link href="/app/membership" className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3">
          <div className="flex-1">
            <p className="font-semibold text-red-900">Your last payment didn&apos;t go through</p>
            <p className="text-sm text-red-900/80">{pastDue.booking_locked ? "Booking is paused until it's fixed. " : ""}Tap to update your card.</p>
          </div>
          <ChevronRight className="text-red-900/60" aria-hidden />
        </Link>
      )}

      {needs.length > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <FileSignature size={20} className="shrink-0 text-amber-700" aria-hidden />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-amber-950">{needs.length === 1 && needs[0].isMe ? "Please sign the waiver" : "Waivers to sign"}</p>
            <p className="text-sm text-amber-900">Needed before booking. About a minute.</p>
          </div>
          <div className="flex flex-col gap-2">
            {needs.map((n) => (
              <Link key={n.id} href={`/sign/${n.id}?back=/app`} className={buttonClass("primary", "md")}>Sign{n.isMe ? "" : ` for ${n.first_name}`}</Link>
            ))}
          </div>
        </div>
      )}

      {next && (
        <Link href="/app/schedule" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3" data-testid="home-next">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-subtle text-ink"><CalendarDays size={20} aria-hidden /></div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{b(next)}</p>
            <p className="text-sm text-muted">{fmtDay(next.s.starts_at, tz)} · {fmtTime(next.s.starts_at, tz)}{upcoming.length > 1 ? ` · +${upcoming.length - 1} more booked` : ""}</p>
          </div>
          {next.status === "waitlisted" ? <Badge tone="yellow">Waitlist</Badge> : <Badge tone="green">Booked</Badge>}
        </Link>
      )}

      <Link href={isMember ? "/app/schedule" : "/app/book"} data-main-action className="flex items-center gap-3 rounded-xl bg-brand text-brand-fg px-4 py-3.5 active:scale-[0.99] transition-transform">
        <CalendarPlus size={24} aria-hidden />
        <div className="flex-1">
          <p className="text-lg font-semibold leading-tight">{isMember ? "Book a class" : "Book an intro"}</p>
          <p className="text-sm opacity-85">{isMember ? "See this week's schedule" : "Meet a coach, try a workout, no pressure"}</p>
        </div>
        <ChevronRight aria-hidden />
      </Link>

      {/* Today's workout, readable right here: every part with its first lines. Tap for the full workout, scores and leaderboard. */}
      <Link href="/app/workout" className="block rounded-xl border border-line bg-surface p-3" data-tour="workout" data-testid="home-workout">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-ink text-white"><Dumbbell size={20} aria-hidden /></div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold">Today&apos;s workout{wod?.benchmark ? ` · ${wod.benchmark}` : ""}</p>
            <p className="text-sm text-muted truncate">{wod ? (wod.title || "Tap to log your score") : "Not posted yet. Log scores and see your PRs here."}</p>
          </div>
          <ChevronRight className="text-muted" aria-hidden />
        </div>
        {parts.length > 0 && (
          <div className="mt-2.5 space-y-2 border-t border-line pt-2.5">
            {parts.map((x, i) => (
              <div key={i} className="text-sm">
                <p className="text-xs font-semibold text-brand-strong">{sectionLabel(x)}{formatLine(x) ? ` · ${formatLine(x)}` : ""}</p>
                <p className="whitespace-pre-line line-clamp-3">{x.body.trim()}</p>
              </div>
            ))}
            <p className="text-sm font-medium text-brand-strong">Log my score</p>
          </div>
        )}
      </Link>

      {chals.length > 0 && (
        <Link href="/app/challenges" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3" data-testid="home-challenge">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700"><Trophy size={20} aria-hidden /></div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{chals[0].c.name}</p>
            <p className="text-sm text-muted truncate">{chals[0].mine ? `You're #${chals[0].rank} with ${chals[0].mine.points} point${chals[0].mine.points === 1 ? "" : "s"}` : chals[0].c.everyone ? "Everyone's in. Come to class to score points." : "Tap to join"}{chals.length > 1 ? ` · +${chals.length - 1} more` : ""}</p>
          </div>
          <ChevronRight className="text-muted" aria-hidden />
        </Link>
      )}

      {shouts.length > 0 && (
        <section aria-label="Shout-outs" className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
          {shouts.map((x, i) => (
            <div key={i} className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-surface py-1.5 pl-1.5 pr-3 text-sm font-medium">
              <Avatar name={x.name} src={x.photo} size={28} />
              <span className="whitespace-nowrap">{x.text}</span>
              {x.kind === "birthday" ? <Cake size={16} className="text-pink-500" aria-hidden /> : <PartyPopper size={16} className="text-amber-500" aria-hidden />}
            </div>
          ))}
        </section>
      )}

      <nav aria-label="More in the app" className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
        {quick.map((q) => {
          const inner = <><q.icon size={18} className="text-brand-strong" aria-hidden /><span className="mt-1 block font-medium">{q.label}</span><span className="block text-xs text-muted">{q.sub}</span></>;
          return q.external
            ? <a key={q.label} href={q.href} target="_blank" rel="noreferrer" className="w-32 shrink-0 rounded-xl border border-line bg-surface p-3">{inner}</a>
            : <Link key={q.label} href={q.href} className="w-32 shrink-0 rounded-xl border border-line bg-surface p-3">{inner}</Link>;
        })}
        {nutrition?.coming_soon && (
          <div className="w-32 shrink-0 rounded-xl border border-line bg-surface p-3">
            <Salad size={18} className="text-emerald-700" aria-hidden /><span className="mt-1 block font-medium">Nutrition</span><Badge tone="violet">Coming soon</Badge>
          </div>
        )}
      </nav>

      {programs.length > 0 && (
        <section aria-labelledby="programs-h" data-testid="addon-programs">
          <h2 id="programs-h" className="mb-1.5 text-sm font-medium text-muted">{covered ? "Add to your training" : "Programs"}</h2>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
            {programs.map((p) => (
              <Link key={p.key} href={`/app/programs/${p.key}`} data-program={p.key} className="shrink-0 w-40 rounded-xl border border-line bg-surface p-3 active:bg-bg">
                <p className="text-sm font-semibold truncate">{p.name}</p>
                <p className="mt-0.5 text-xs text-muted line-clamp-2 min-h-8">{PROGRAM_BLURB[p.key] ?? "Tap to learn more."}</p>
                <p className="mt-2 text-xs font-medium">{p.coming_soon ? <Badge tone="violet">Coming soon</Badge> : <span className="text-brand-strong">{covered ? "Ask about adding" : "Learn more"}</span>}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
