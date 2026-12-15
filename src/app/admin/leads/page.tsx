import Link from "@/components/link";
import { twilioReady } from "@/lib/sms";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Tabs, Badge, Empty, Input, Select, Button, ButtonLink } from "@/components/ui";
import { StatCard, type SparkPoint } from "@/components/stat-card";
import { getStages, getDeskStaff, boardLeads, listLeads, daysSince } from "@/lib/leads";
import { localDate } from "@/lib/time";
import { gymBaseUrl } from "@/lib/domains";
import { siteUrl } from "@/lib/site";
import { leadKey } from "@/lib/lead-key";
import { LEAD_SOURCES, STAGE_TONE } from "@/lib/crm-text";
import { prettyPhone } from "@/lib/utils";
import { Board } from "./board";
import { AddLeadButton, CopyButton, LeadSettingsForm, TemplateEditor, MergeFieldHelp, RotateKey } from "./client";
import { Target, ExternalLink, FlaskConical } from "lucide-react";

export const metadata = { title: "Leads" };

type Sp = { tab?: string; stage?: string; source?: string; owner?: string; q?: string; days?: string; new?: string };
type Wk = { start: string; leads: number; booked: number; intros: number; showed: number; won: number };
const wk = (d: string) => `Week of ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const tab = sp.tab ?? "board";
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  const supabase = await supabaseServer();
  const [stages, staff, { data: series }, { data: members }] = await Promise.all([
    getStages(ctx.gymId), getDeskStaff(ctx.gymId), supabase.rpc("lead_series", { p_gym: ctx.gymId }),
    supabase.from("people").select("id, first_name, last_name").eq("gym_id", ctx.gymId).in("status", ["active", "trial", "past_due", "frozen"]).is("archived_at", null).order("first_name").limit(1000),
  ]);
  const owners = Object.fromEntries(staff.map((s) => [s.user_id, s.name]));
  const w = (series ?? []) as Wk[];
  const last4 = w.slice(-5, -1).concat(w.slice(-1)); // ~30 days incl. this week
  const sum = (k: keyof Wk) => last4.reduce((a, x) => a + Number(x[k]), 0);
  const showRate = sum("intros") ? Math.round((sum("showed") / sum("intros")) * 100) : null;
  const spark = (k: keyof Wk, fmt = (n: number) => String(n)): SparkPoint[] => w.map((x) => ({ label: wk(x.start), value: Number(x[k]), display: fmt(Number(x[k])) }));
  const rateSpark: SparkPoint[] = w.map((x) => ({ label: wk(x.start), value: x.intros ? Math.round((x.showed / x.intros) * 100) : 0, display: x.intros ? `${Math.round((x.showed / x.intros) * 100)}% of ${x.intros}` : "No intros" }));
  const link = `${await gymBaseUrl(ctx.gymId, ctx.gymSlug)}/intro/${ctx.gymSlug}`;

  return (
    <div>
      <PageHeader title="Leads" subtitle="Every lead from first hello to joined."
        actions={<>
          <CopyButton value={link} label="Copy intro link" />
          <AddLeadButton staff={staff} members={(members ?? []).map((m) => ({ id: m.id, name: `${m.first_name} ${m.last_name}` }))} me={ctx.userId} startOpen={sp.new === "1"} />
        </>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="New leads" value={sum("leads")} hint="Last 30 days" href="/admin/leads?tab=list&days=30" cta="See the list" spark={spark("leads")} sparkLabel="New leads per week" />
        <StatCard label="Intros booked" value={sum("booked")} hint="Last 30 days" href="/admin/leads?tab=list&stage=intro_booked" cta="See who's booked" spark={spark("booked")} sparkLabel="Intros booked per week" />
        <StatCard label="Show rate" value={showRate == null ? "–" : `${showRate}%`} hint={`${sum("showed")} of ${sum("intros")} intros showed`} href="/admin/leads?tab=list&stage=no_show" cta="See no-shows" spark={rateSpark} sparkLabel="Show rate per week" />
        <StatCard label="Joined" value={sum("won")} hint={sum("leads") ? `${Math.round((sum("won") / sum("leads")) * 100)}% of new leads` : "Last 30 days"} href="/admin/leads?tab=list&stage=won" cta="See who joined" spark={spark("won")} sparkLabel="Joined per week" />
      </div>
      <Tabs base="/admin/leads" active={tab} tabs={[
        { key: "board", label: "Pipeline" }, { key: "list", label: "List" },
        ...(isAdmin ? [{ key: "settings", label: "Settings & website form" }] : []),
      ]} />
      <div className="mt-5">
        {tab === "list" ? <List sp={sp} owners={owners} stages={stages} staff={staff} />
          : tab === "settings" && isAdmin ? <Settings link={link} staff={staff} />
          : <Board stages={stages} leads={await boardLeads(ctx)} owners={owners} today={localDate(new Date(), ctx.settings.contact.timezone || "America/Los_Angeles")} tz={ctx.settings.contact.timezone || "America/Los_Angeles"} />}
      </div>
    </div>
  );
}

async function List({ sp, owners, stages, staff }: { sp: Sp; owners: Record<string, string>; stages: Awaited<ReturnType<typeof getStages>>; staff: Awaited<ReturnType<typeof getDeskStaff>> }) {
  const ctx = await requireContext(DESK);
  const rows = await listLeads(ctx, { stage: sp.stage, source: sp.source, owner: sp.owner, q: sp.q, days: sp.days ? Number(sp.days) : undefined });
  const stageName = Object.fromEntries(stages.map((s) => [s.key, s.name]));
  return (
    <div>
      <form className="flex flex-wrap gap-2 mb-4" action="/admin/leads">
        <input type="hidden" name="tab" value="list" />
        <Input name="q" type="search" enterKeyHint="search" defaultValue={sp.q} placeholder="Search name, phone, email" className="w-56" />
        <Select name="stage" defaultValue={sp.stage ?? ""} className="w-40"><option value="">All stages</option>{stages.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</Select>
        <Select name="source" defaultValue={sp.source ?? ""} className="w-44"><option value="">All sources</option>{LEAD_SOURCES.map((s) => <option key={s}>{s}</option>)}<option>Zapier / webhook</option></Select>
        <Select name="owner" defaultValue={sp.owner ?? ""} className="w-40"><option value="">Any owner</option><option value="none">No owner</option>{staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}</Select>
        <Select name="days" defaultValue={sp.days ?? ""} className="w-36"><option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></Select>
        <Button variant="outline">Filter</Button>
        {(sp.q || sp.stage || sp.source || sp.owner || sp.days) && <Link href="/admin/leads?tab=list" className="self-center text-sm text-muted underline">Clear</Link>}
      </form>
      {rows.length === 0 ? <Empty icon={<Target />} title="No leads match" body="Try a different filter." /> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-3 font-medium">Name</th><th className="px-4 py-3 font-medium">Stage</th><th className="px-4 py-3 font-medium hidden md:table-cell">Source</th>
                <th className="px-4 py-3 font-medium hidden lg:table-cell">Interest</th><th className="px-4 py-3 font-medium hidden md:table-cell">Owner</th>
                <th className="px-4 py-3 font-medium">Follow up</th><th className="px-4 py-3 font-medium hidden lg:table-cell">Last contact</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const c = daysSince(l.last_contact_at);
                return (
                  <tr key={l.id} className="border-b border-line last:border-0 hover:bg-bg">
                    <td className="px-4 py-3"><Link href={`/admin/leads/${l.id}`} className="font-medium hover:underline">{l.first_name} {l.last_name}</Link><p className="text-xs text-muted">{prettyPhone(l.phone) || l.email}</p></td>
                    <td className="px-4 py-3"><Badge tone={STAGE_TONE[l.stage] ?? "gray"}>{stageName[l.stage] ?? l.stage}</Badge></td>
                    <td className="px-4 py-3 hidden md:table-cell">{l.source ?? "–"}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">{l.interest ?? "–"}</td>
                    <td className="px-4 py-3 hidden md:table-cell">{l.owner_user_id ? owners[l.owner_user_id] ?? "–" : <span className="text-amber-700">No owner</span>}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{l.next_follow_up ? new Date(`${l.next_follow_up}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–"}</td>
                    <td className="px-4 py-3 hidden lg:table-cell">{c == null ? <span className="text-red-600">Never</span> : c === 0 ? "Today" : `${c}d ago`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

async function Settings({ link, staff }: { link: string; staff: Awaited<ReturnType<typeof getDeskStaff>> }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: templates } = await supabase.from("message_templates").select("id, key, channel, subject, body, is_active").eq("gym_id", ctx.gymId).order("key").order("channel", { ascending: false });
  const order = ["lead_welcome", "intro_confirm", "intro_reminder_24h", "intro_reminder_2h", "intro_noshow", "referral_reward"];
  const sorted = (templates ?? []).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const key = await leadKey(ctx.gymId);
  const hook = `${siteUrl()}/api/leads/${ctx.gymSlug}?key=${key}`;
  const embed = `<div id="intro-form"></div>\n<script src="${siteUrl()}/embed.js" data-gym="${ctx.gymSlug}" data-target="intro-form" async></script>`;
  const texting = await twilioReady(ctx.gymId), email = !!process.env.RESEND_API_KEY;
  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Your intro page" subtitle="Share it anywhere: Instagram bio, Google profile, texts." />
          <div className="px-5 pb-5 space-y-3">
            <div className="flex gap-2"><Input readOnly value={link} className="font-mono text-xs" /><CopyButton value={link} /><a href={link} target="_blank" rel="noreferrer"><Button variant="outline" type="button"><ExternalLink size={16} /></Button></a></div>
            <p className="text-xs text-muted">Add <code>?utm_source=instagram</code> (or google, flyer, event…) to the end to see where leads come from.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Put the form on your website" subtitle="Paste this where you want the form, for example on your Book an intro page." />
          <div className="px-5 pb-5 space-y-3">
            <pre className="text-xs bg-zinc-950 text-zinc-100 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-all">{embed}</pre>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={embed} label="Copy code" />
              <ButtonLink href="/try" variant="secondary" data-testid="open-practice-site"><FlaskConical size={16} aria-hidden />Try it on a practice website</ButtonLink>
            </div>
            <p className="text-xs text-muted">The practice website has this form and a contact form. What you type there lands in your pipeline marked &ldquo;Test website&rdquo;, with one button to remove it after.</p>
            <ol className="text-sm text-muted list-decimal pl-5 space-y-1">
              <li>WordPress: edit the page, add a <b>Custom HTML</b> block, paste, then Update.</li>
              <li>Squarespace or Wix: add an <b>Embed / Code</b> block, paste, then Save.</li>
              <li>Prefer a button? Link it to your intro page above instead.</li>
            </ol>
          </div>
        </Card>
        <Card>
          <CardHeader title="Facebook, Instagram and Zapier leads" subtitle="Send leads from ads or other tools straight into your pipeline." action={<RotateKey />} />
          <div className="px-5 pb-5 space-y-3 text-sm">
            <div className="flex gap-2"><Input readOnly value={hook} className="font-mono text-xs" /><CopyButton value={hook} /></div>
            <ol className="text-muted list-decimal pl-5 space-y-1">
              <li>In Zapier, make a Zap: <b>Facebook Lead Ads → New Lead</b>.</li>
              <li>Action: <b>Webhooks by Zapier → POST</b>. Paste the link above as the URL. Payload type: JSON.</li>
              <li>Map the fields: first_name, last_name, email, phone (and interest if your form asks). Add <code>source</code> = Instagram or Facebook lead ad.</li>
              <li>Test it. The lead shows up in New lead, gets the welcome text and you get an alert.</li>
            </ol>
            <p className="text-xs text-muted">Keep this link private. Anyone with it can add leads. Use &ldquo;New key&rdquo; if it gets out.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Lead owners and referral reward" />
          <div className="px-5 pb-5"><LeadSettingsForm staff={staff} rules={ctx.settings.rules as Record<string, unknown>} /></div>
        </Card>
      </div>
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Automatic messages</h2>
          <p className="text-sm text-muted">Texts only go to people who agreed to texts. {texting ? "" : "Texting turns on in Phase 5 (Twilio). "}{email ? "" : "Email needs Resend (Settings > Connections). "}Until then each message is saved on the lead&apos;s timeline as &ldquo;not sent&rdquo; so you can see what would go out.</p>
          <div className="mt-2"><MergeFieldHelp /></div>
        </div>
        {sorted.map((t) => <TemplateEditor key={t.id} t={t} />)}
      </div>
    </div>
  );
}
