import Link from "@/components/link";
import { notFound } from "next/navigation";
import { CalendarHeart, Users2 } from "lucide-react";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Badge, Empty, Stat } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { addDays, localDate } from "@/lib/time";
import { EventEditor } from "./editor";

export const metadata = { title: "Event" };

type Stats = { guests: number; invited: number; waivers: number; came: number; joined: number; top_inviters: { id: string; first_name: string; last_name: string; n: number }[] };
type Guest = { id: string; invited_by: string | null; waiver_signed_at: string | null; attended_at: string | null; created_at: string;
  person: { id: string; first_name: string; last_name: string; status: string } | null; inviter: { first_name: string; last_name: string } | null };

export default async function EventAdmin({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { id } = await params;
  const supabase = await supabaseServer();
  const isNew = id === "new";
  const { data: ev } = isNew ? { data: null } : await supabase.from("events").select("*").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!isNew && !ev) notFound();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  let stats: Stats | null = null, guests: Guest[] = [], pages: { id: string; title: string; slug: string }[] = [];
  if (ev) {
    const [s, g, p] = await Promise.all([
      supabase.rpc("event_stats", { p_event: ev.id }),
      supabase.from("event_guests").select("id, invited_by, waiver_signed_at, attended_at, created_at, person:people!event_guests_person_id_fkey(id, first_name, last_name, status), inviter:people!event_guests_invited_by_fkey(first_name, last_name)")
        .eq("event_id", ev.id).order("created_at", { ascending: false }).limit(200),
      supabase.from("landing_pages").select("id, title, slug").eq("event_id", ev.id),
    ]);
    stats = s.data as Stats; guests = (g.data ?? []) as unknown as Guest[]; pages = p.data ?? [];
  }
  return (
    <div className="space-y-4">
      {ev && <SetCrumb id={ev.id} label={ev.name} />}
      <PageHeader title={ev ? ev.name : "New event"} subtitle="Members invite friends while it's on. Each friend becomes a lead credited to the member." />
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Stat label="Guests" value={`${stats.guests}${ev!.capacity ? ` / ${ev!.capacity}` : ""}`} />
          <Stat label="Invited by members" value={stats.invited} />
          <Stat label="Waivers signed" value={stats.waivers} />
          <Stat label="Came in" value={stats.came} />
          <Stat label="Joined" value={stats.joined} />
        </div>
      )}
      <div className="grid lg:grid-cols-[1fr_360px] 2xl:grid-cols-[1fr_420px] gap-4 items-start">
        <div className="space-y-4">
          <EventEditor id={ev?.id ?? null} initial={{
            name: ev?.name ?? "", description: ev?.description ?? "", starts_on: ev?.starts_on ?? addDays(today, 14), ends_on: ev?.ends_on ?? addDays(today, 20),
            capacity: ev?.capacity ? String(ev.capacity) : "", guest_passes: String(ev?.guest_passes ?? 2), tag: ev?.tag ?? "", is_active: ev?.is_active ?? true,
          }} />
          {ev && (
            <Card>
              <CardHeader title="Guest list" subtitle="Guests are marked “came” automatically when they check in." />
              {!guests.length ? <Empty icon={<Users2 size={20} />} title="No guests yet" /> : (
                <ul className="divide-y divide-line">
                  {guests.map((g) => g.person && (
                    <li key={g.id}>
                      <Link href={`/admin/people/${g.person.id}`} className="flex flex-wrap items-center gap-2 px-4 py-2.5 hover:bg-zinc-50 min-h-12">
                        <span className="font-medium">{g.person.first_name} {g.person.last_name}</span>
                        {g.inviter && <span className="text-xs text-muted">invited by {g.inviter.first_name} {g.inviter.last_name}</span>}
                        <span className="ml-auto flex gap-1.5">
                          <Badge tone={g.waiver_signed_at ? "green" : "yellow"}>{g.waiver_signed_at ? "Waiver signed" : "No waiver"}</Badge>
                          {g.attended_at && <Badge tone="blue">Came</Badge>}
                          {["active", "trial"].includes(g.person.status) && <Badge tone="violet">Joined</Badge>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
        {ev && (
          <div className="space-y-4">
            <Card>
              <CardHeader title="Sign-up page" subtitle="Friends sign up here. Members' invite links point to it." />
              {pages.length ? (
                <ul className="divide-y divide-line">
                  {pages.map((p) => <li key={p.id}><Link href={`/admin/marketing/pages/${p.id}`} className="block px-4 py-3 hover:bg-zinc-50 font-medium min-h-12">{p.title}</Link></li>)}
                </ul>
              ) : (
                <div className="px-5 pb-4 text-sm text-muted">No page is linked yet. <Link href="/admin/marketing/pages/new" className="underline text-ink">Make one</Link> and pick this event.</div>
              )}
            </Card>
            <Card>
              <CardHeader title="Top inviters" />
              {!stats?.top_inviters.length ? <Empty icon={<CalendarHeart size={20} />} title="No member invites yet" /> : (
                <ol className="divide-y divide-line">
                  {stats.top_inviters.map((t, i) => (
                    <li key={t.id}><Link href={`/admin/people/${t.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-50 min-h-12">
                      <span className="w-5 text-muted tabular-nums">{i + 1}</span><span className="flex-1 font-medium">{t.first_name} {t.last_name}</span><span className="text-sm tabular-nums">{t.n}</span>
                    </Link></li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
