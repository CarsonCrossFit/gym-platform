import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Card, Badge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { FileSignature, CalendarPlus, Dumbbell, Flame, ChevronRight, Sparkles, QrCode, Bell, Gift } from "lucide-react";
import { tzOf } from "@/lib/schedule";
import { fmtDay, fmtTime } from "@/lib/time";
import { DismissNotes } from "./dismiss-notes";
import { InstallHint } from "./install-hint";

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
      <div>
        <p className="text-sm text-muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })}</p>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[28px] leading-tight font-black tracking-tight">Hi {me?.preferred_name || me?.first_name || "there"}!</h1>
          {me && <Link href="/app/checkin" className="h-10 px-3 rounded-xl border border-line bg-surface text-sm font-semibold inline-flex items-center gap-1.5"><QrCode size={16} />Check in</Link>}
        </div>
      </div>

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

      <div className="grid grid-cols-2 gap-3">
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
      </div>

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

      {lift && (
        <a href={lift} target="_blank" rel="noreferrer" className="block">
          <Card className="p-4 flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-ink text-white"><Dumbbell size={20} /></div>
            <div className="flex-1"><p className="font-semibold">Lift Check</p><p className="text-sm text-muted">Film a lift, get instant form feedback</p></div>
            <ChevronRight className="text-muted" />
          </Card>
        </a>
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
