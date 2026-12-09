import Link from "next/link";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Card, Badge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { FileSignature, CalendarPlus, Dumbbell, Flame, ChevronRight, Sparkles } from "lucide-react";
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

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })}</p>
        <h1 className="text-[28px] leading-tight font-black tracking-tight">Hi {me?.preferred_name || me?.first_name || "there"}!</h1>
      </div>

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

      <Link href="/app/schedule" className="block">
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
