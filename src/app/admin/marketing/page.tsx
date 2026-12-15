import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, Tabs, Badge, Empty, buttonClass } from "@/components/ui";
import { StatCard, type SparkPoint } from "@/components/stat-card";
import { siteUrl } from "@/lib/site";
import { TRIGGERS, triggerLabel, channelLabel, describeFilter, type SegmentFilter, type Step } from "@/lib/comms-text";
import { fmtDate, fmtDateTime } from "@/lib/utils";
import { fmtYmd } from "@/lib/time";
import { Megaphone, Workflow, Users2, LayoutTemplate, ChevronRight, CalendarHeart, Plus } from "lucide-react";
import { AutomationToggle, NewButton } from "./client";
import { newCampaign, newAutomation } from "./actions";

export const metadata = { title: "Marketing" };

type Wk = { start: string; sent: number; delivered: number; emails: number; opened: number; replies: number; optouts: number };
const wk = (d: string) => `Week of ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
const STATUS_TONE: Record<string, "gray" | "blue" | "green" | "yellow"> = { draft: "gray", scheduled: "blue", sent: "green", cancelled: "yellow" };

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  const tab = ["campaigns", "automations", "segments", "pages"].includes(sp.tab ?? "") ? sp.tab! : "campaigns";
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const { data: series } = await supabase.rpc("comms_series", { p_gym: ctx.gymId });
  const w = (series ?? []) as Wk[];
  const last4 = w.slice(-4);
  const sum = (k: keyof Wk) => last4.reduce((a, x) => a + Number(x[k]), 0);
  const spark = (k: keyof Wk): SparkPoint[] => w.map((x) => ({ label: wk(x.start), value: Number(x[k]), display: String(x[k]) }));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  const rate = (a: keyof Wk, b: keyof Wk): SparkPoint[] => w.map((x) => ({ label: wk(x.start), value: Number(x[b]) ? Math.round((Number(x[a]) / Number(x[b])) * 100) : 0, display: Number(x[b]) ? `${Math.round((Number(x[a]) / Number(x[b])) * 100)}% of ${x[b]}` : "None sent" }));

  return (
    <div>
      <PageHeader title="Marketing" subtitle="Campaigns, automations, segments and landing pages." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="Messages sent" value={sum("sent")} hint="Last 4 weeks · texts, email, app" href="/admin/marketing?tab=campaigns" cta="See campaigns" spark={spark("sent")} sparkLabel="Messages sent per week" />
        <StatCard label="Email open rate" value={pct(sum("opened"), sum("emails"))} hint={`${sum("opened")} of ${sum("emails")} emails opened`} href="/admin/marketing?tab=campaigns" cta="See results" spark={rate("opened", "emails")} sparkLabel="Open rate per week" />
        <StatCard label="Replies" value={sum("replies")} hint="Texts and app messages in" href="/admin/messages?f=all" cta="Open the inbox" spark={spark("replies")} sparkLabel="Replies per week" />
        <StatCard label="Opt-outs" value={sum("optouts")} hint="STOP replies and unsubscribes" tone={sum("optouts") > 5 ? "down" : undefined} href="/admin/marketing?tab=segments" cta="See segments" spark={spark("optouts")} sparkLabel="Opt-outs per week" />
      </div>
      <Tabs base="/admin/marketing" active={tab} tabs={[
        { key: "campaigns", label: "Campaigns" }, { key: "automations", label: "Automations" }, { key: "segments", label: "Segments" }, { key: "pages", label: "Pages & events" },
      ]} />
      <div className="mt-5">
        {tab === "campaigns" && <Campaigns tz={tz} />}
        {tab === "automations" && <Automations />}
        {tab === "segments" && <Segments />}
        {tab === "pages" && <Pages slug={ctx.gymSlug} />}
      </div>
    </div>
  );
}

async function Campaigns({ tz }: { tz: string }) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: rows } = await supabase.from("campaigns").select("id, name, channel, status, send_at, sent_at, recipients, created_at, segments(name)").eq("gym_id", ctx.gymId).order("created_at", { ascending: false }).limit(100);
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-3">
        <p className="text-sm text-muted">One-off texts, emails or pushes to a segment, now or later.</p>
        <form action={async () => { "use server"; await newCampaign(); }}><NewButton label="New campaign" /></form>
      </div>
      {!rows?.length ? <Card><Empty icon={<Megaphone size={20} />} title="No campaigns yet" body="Try one to members who haven't been in for 10 days." /></Card> : (
        <Card className="divide-y divide-line">
          {rows.map((c) => (
            <Link key={c.id} href={`/admin/marketing/campaigns/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 min-h-14">
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">{c.name}</p>
                <p className="text-xs text-muted truncate">{channelLabel(c.channel)} · {(c.segments as unknown as { name: string } | null)?.name ?? "No audience yet"}</p>
              </div>
              <div className="text-right text-xs text-muted hidden sm:block">
                {c.status === "sent" ? <>{c.recipients} people · {fmtDate(c.sent_at, tz)}</> : c.status === "scheduled" ? <>Sends {fmtDateTime(c.send_at, tz)}</> : <>Edited {fmtDate(c.created_at, tz)}</>}
              </div>
              <Badge tone={STATUS_TONE[c.status] ?? "gray"}>{c.status === "sent" ? "Sent" : c.status === "scheduled" ? "Scheduled" : c.status === "draft" ? "Draft" : "Cancelled"}</Badge>
              <ChevronRight size={16} className="text-muted" />
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}

async function Automations() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const [{ data: rows }, { data: runs }] = await Promise.all([
    supabase.from("automations").select("id, key, name, description, trigger, steps, enabled, sort_order").eq("gym_id", ctx.gymId).order("sort_order").order("created_at"),
    supabase.from("automation_runs").select("automation_id, status").eq("gym_id", ctx.gymId).eq("is_test", false).eq("status", "active"),
  ]);
  const active = new Map<string, number>();
  for (const r of runs ?? []) active.set(r.automation_id, (active.get(r.automation_id) ?? 0) + 1);
  const groups = [...new Set(TRIGGERS.map((t) => t.group))];
  const anyOn = (rows ?? []).some((r) => r.enabled);
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3">
        <p className="text-sm text-muted">Messages and tasks that run on their own. {anyOn ? "" : "Everything starts off: open one, check the wording, run a test, then turn it on."}</p>
        <form action={async () => { "use server"; await newAutomation(); }}><NewButton label="New automation" /></form>
      </div>
      {groups.map((g) => {
        const list = (rows ?? []).filter((r) => (TRIGGERS.find((t) => t.key === r.trigger)?.group ?? "Other") === g);
        if (!list.length) return null;
        return (
          <section key={g}>
            <h2 className="text-xs font-semibold text-muted mb-2">{g}</h2>
            <Card className="divide-y divide-line">
              {list.map((a) => {
                const steps = (a.steps ?? []) as Step[];
                const sends = steps.filter((s) => s.type === "send").length;
                return (
                  <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <Link href={`/admin/marketing/automations/${a.id}`} className="min-w-0 flex-1 group">
                      <p className="font-medium group-hover:underline">{a.name}</p>
                      <p className="text-xs text-muted">When: {triggerLabel(a.trigger)} · {sends} {sends === 1 ? "message" : "messages"}{active.get(a.id) ? ` · ${active.get(a.id)} in progress` : ""}</p>
                      {a.description && <p className="text-xs text-muted mt-0.5 line-clamp-1">{a.description}</p>}
                    </Link>
                    <AutomationToggle id={a.id} enabled={a.enabled} name={a.name} />
                  </div>
                );
              })}
            </Card>
          </section>
        );
      })}
    </div>
  );
}

async function Segments() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: rows } = await supabase.from("segments").select("id, name, filter").eq("gym_id", ctx.gymId).order("created_at");
  const counts = await Promise.all((rows ?? []).map((s) => supabase.rpc("segment_preview", { p_gym: ctx.gymId, p_filter: s.filter, p_channel: null, p_limit: 0 })));
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-3">
        <p className="text-sm text-muted">Saved lists that update themselves. Use them for campaigns.</p>
        <Link href="/admin/marketing/segments/new" className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-brand text-brand-fg font-semibold text-sm">New segment</Link>
      </div>
      {!rows?.length ? <Card><Empty icon={<Users2 size={20} />} title="No segments yet" /></Card> : (
        <Card className="divide-y divide-line">
          {rows.map((s, i) => (
            <Link key={s.id} href={`/admin/marketing/segments/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 min-h-14">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-muted truncate">{describeFilter(s.filter as SegmentFilter)}</p>
              </div>
              <span className="text-sm font-semibold tabular-nums">{(counts[i].data as { total?: number } | null)?.total ?? "–"}</span>
              <span className="text-xs text-muted">people</span>
              <ChevronRight size={16} className="text-muted" />
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}

async function Pages({ slug }: { slug: string }) {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const [{ data: pages }, { data: events }, { data: guests }] = await Promise.all([
    supabase.from("landing_pages").select("id, slug, title, is_active, tag, event_id").eq("gym_id", ctx.gymId).order("created_at"),
    supabase.from("events").select("id, name, starts_on, ends_on, is_active, capacity").eq("gym_id", ctx.gymId).order("starts_on", { ascending: false }),
    supabase.from("event_guests").select("event_id").eq("gym_id", ctx.gymId),
  ]);
  const { data: leads } = await supabase.from("people").select("tags").eq("gym_id", ctx.gymId).not("tags", "eq", "{}").limit(5000);
  const tagCount = (t: string | null) => (t ? (leads ?? []).filter((p) => (p.tags as string[]).includes(t)).length : 0);
  const gCount = (id: string) => (guests ?? []).filter((g) => g.event_id === id).length;
  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <section className="space-y-3">
        <div className="flex justify-between items-center gap-3">
          <h2 className="font-semibold">Landing pages</h2>
          <Link href="/admin/marketing/pages/new" className={buttonClass("secondary")}><Plus size={16} />New page</Link>
        </div>
        {!pages?.length ? <Card><Empty icon={<LayoutTemplate size={20} />} title="No pages yet" body="A page for an offer or event, with its own sign-up form." /></Card> : (
          <Card className="divide-y divide-line">
            {pages.map((p) => (
              <Link key={p.id} href={`/admin/marketing/pages/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 min-h-14">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.title}</p>
                  <p className="text-xs text-muted truncate">{siteUrl().replace(/^https?:\/\//, "")}/p/{slug}/{p.slug}</p>
                </div>
                <span className="text-xs text-muted">{tagCount(p.tag)} sign-ups</span>
                <Badge tone={p.is_active ? "green" : "gray"}>{p.is_active ? "Live" : "Off"}</Badge>
              </Link>
            ))}
          </Card>
        )}
      </section>
      <section className="space-y-3">
        <div className="flex justify-between items-center gap-3">
          <h2 className="font-semibold">Events</h2>
          <Link href="/admin/marketing/events/new" className={buttonClass("secondary")}><Plus size={16} />New event</Link>
        </div>
        {!events?.length ? <Card><Empty icon={<CalendarHeart size={20} />} title="No events yet" body="Like a bring-a-friend week: members invite friends while it runs." /></Card> : (
          <Card className="divide-y divide-line">
            {events.map((e) => (
              <Link key={e.id} href={`/admin/marketing/events/${e.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 min-h-14">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{e.name}</p>
                  <p className="text-xs text-muted">{fmtYmd(e.starts_on)} to {fmtYmd(e.ends_on)}</p>
                </div>
                <span className="text-xs text-muted">{gCount(e.id)}{e.capacity ? ` / ${e.capacity}` : ""} guests</span>
                <Badge tone={e.is_active ? "green" : "gray"}>{e.is_active ? "On" : "Off"}</Badge>
              </Link>
            ))}
          </Card>
        )}
        <p className="text-xs text-muted flex items-center gap-1.5"><Workflow size={14} />Members invite friends from Bring a friend in their app while an event is on.</p>
      </section>
    </div>
  );
}
