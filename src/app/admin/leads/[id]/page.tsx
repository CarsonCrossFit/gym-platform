import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Badge } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { getStages, getDeskStaff } from "@/lib/leads";
import { cardOnFile } from "@/lib/billing";
import { cardsReady } from "@/lib/stripe";
import { STAGE_TONE, LIFECYCLE } from "@/lib/crm-text";
import { fmtDay, fmtTime, localDate } from "@/lib/time";
import { prettyPhone, fmtDateTime } from "@/lib/utils";
import { SellPlan } from "@/app/admin/people/[id]/membership-actions";
import { StagePicker, QuickActions, IntroPanel, OfferPanel, OwnerSelect, LeadInfoForm, Reopen } from "./client";
import { Phone, Mail, MessageSquareText, StickyNote, Cog, CalendarClock, Clock, ExternalLink, Gift, CheckCircle2, XCircle } from "lucide-react";

export const metadata = { title: "Lead" };

const ICON = { call: Phone, text: MessageSquareText, email: Mail, note: StickyNote, system: Cog, task: CalendarClock } as const;
const TEMPLATE_NAME: Record<string, string> = {
  lead_welcome: "Welcome", intro_confirm: "Intro confirmation", intro_reminder_24h: "Day-before reminder",
  intro_reminder_2h: "2-hour reminder", intro_noshow: "Missed-intro follow-up",
};

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(DESK);
  const { id } = await params;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const { data: lead } = await supabase.from("leads").select("*, people!leads_person_id_fkey(*), referrer:people!leads_referrer_person_id_fkey(id, first_name, last_name)").eq("id", id).maybeSingle();
  if (!lead || lead.gym_id !== ctx.gymId) notFound();
  const p = lead.people as Record<string, string | boolean | null> & { id: string; first_name: string; last_name: string };
  const ref = lead.referrer as { id: string; first_name: string; last_name: string } | null;
  const [stages, staff, { data: acts }, { data: sched }, { data: intro }, { data: resources }, { data: plans }, card, { data: ms }] = await Promise.all([
    getStages(ctx.gymId), getDeskStaff(ctx.gymId),
    supabase.from("activities").select("id, kind, body, direction, status, meta, due_at, done_at, created_at, created_by").eq("person_id", p.id).order("created_at", { ascending: false }).limit(200),
    supabase.from("scheduled_messages").select("id, template_key, send_at").eq("person_id", p.id).is("sent_at", null).is("cancelled_at", null).order("send_at"),
    supabase.from("appointments").select("id, starts_at, status, resources(name)").eq("person_id", p.id).eq("kind", "intro").order("starts_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("resources").select("id, name").eq("gym_id", ctx.gymId).eq("kind", "intro").eq("is_active", true).order("sort_order"),
    supabase.from("plans").select("id, name, price_cents, interval, kind").eq("gym_id", ctx.gymId).eq("is_active", true).order("sort_order").order("price_cents", { ascending: false }),
    cardOnFile(p.id).catch(() => null),
    supabase.from("memberships").select("id, status, start_date, plans(name)").eq("person_id", p.id).order("created_at", { ascending: false }).limit(1),
  ]);
  const name = `${p.first_name} ${p.last_name ?? ""}`.trim();
  const stageName = Object.fromEntries(stages.map((s) => [s.key, s.name]));
  const owners = Object.fromEntries(staff.map((s) => [s.user_id, s.name]));
  const today = localDate(new Date(), tz);
  const tasks = (acts ?? []).filter((a) => a.kind === "task" && !a.done_at);
  const timeline = (acts ?? []).filter((a) => a.kind !== "task");
  const utm = (lead.utm ?? {}) as Record<string, string>;
  const membership = ms?.[0] as { id: string; status: string; start_date: string | null; plans: { name: string } | null } | undefined;
  const lc = LIFECYCLE[String(p.lifecycle ?? "lead")];
  const introRow = intro as { id: string; starts_at: string; status: string; resources: { name: string } | null } | null;

  return (
    <div>
      <SetCrumb id={id} label={name} />
      <PageHeader title={<span className="flex flex-wrap items-center gap-3">{name}<Badge tone={STAGE_TONE[lead.stage] ?? "gray"}>{stageName[lead.stage] ?? lead.stage}</Badge>{lead.stage === "won" && lc && <Badge tone={lc.tone}>{lc.label}</Badge>}</span>}
        subtitle={<>{[lead.source, lead.interest].filter(Boolean).join(" · ")}{" · "}Lead since {new Date(lead.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}</>}
        actions={<>
          <Link href={`/admin/people/${p.id}`} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg border border-line bg-surface text-sm font-semibold"><ExternalLink size={16} />Full profile</Link>
          {lead.stage !== "won" && <SellPlan personId={p.id} plans={plans ?? []} hasCard={card} stripeOn={await cardsReady(ctx.gymId)} label="Sign them up" defaultPlanId={lead.offer_plan_id ?? ""} />}
        </>} />

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader title="Next step" action={<StagePicker leadId={lead.id} stage={lead.stage} stages={stages} />} />
            <div className="px-5 pb-5">
              {lead.stage === "won" ? (
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="text-emerald-600 shrink-0" />
                  <div>
                    <p className="font-semibold">Joined{membership?.plans?.name ? ` on ${membership.plans.name}` : ""}{lead.converted_at ? ` · ${new Date(lead.converted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}` : ""}</p>
                    <p className="text-sm text-muted">Their lead history stays here and on their profile. {ref ? `${ref.first_name} gets the referral reward.` : ""}</p>
                  </div>
                </div>
              ) : lead.stage === "lost" ? (
                <div className="flex flex-wrap items-center gap-3">
                  <XCircle className="text-zinc-400" />
                  <p className="flex-1 text-sm">Marked lost{lead.lost_reason ? `: ${lead.lost_reason}` : ""}. They stay on your list for win-back.</p>
                  <Reopen leadId={lead.id} />
                </div>
              ) : ["intro_showed", "offer_made"].includes(lead.stage) ? (
                <OfferPanel leadId={lead.id} plans={plans ?? []} current={lead.offer_plan_id} note={lead.offer_note} firstName={p.first_name} />
              ) : (
                <IntroPanel personId={p.id} firstName={p.first_name} tz={tz} today={today} resources={resources ?? []}
                  intro={introRow ? { id: introRow.id, starts_at: introRow.starts_at, status: introRow.status, name: introRow.resources?.name ?? "Intro" } : null} />
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Reach out" subtitle={lead.last_contact_at ? `Last contact ${fmtDateTime(lead.last_contact_at, tz)}` : "Not contacted yet. Leads reached in the first 5 minutes are far more likely to book."} />
            <div className="px-5 pb-5">
              <QuickActions personId={p.id} firstName={p.first_name} phone={(p.phone as string) ?? null} email={(p.email as string) ?? null} smsOk={!!p.sms_opt_in}
                followUp={lead.next_follow_up} today={today} />
              {tasks.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {tasks.map((t) => (
                    <li key={t.id} className={`rounded-xl border px-3 py-2 text-sm flex items-center gap-2 ${t.due_at && localDate(t.due_at, tz) < today ? "border-red-200 bg-red-50" : "border-line"}`}>
                      <CalendarClock size={16} className="text-muted" />
                      <span className="flex-1">{t.body}</span>
                      <span className="text-xs text-muted">{t.due_at ? fmtDay(t.due_at, tz) : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Timeline" subtitle="Every text, email, call, note, booking and stage change." />
            <ol className="px-5 pb-5 space-y-0">
              {(sched ?? []).map((s) => (
                <li key={s.id} className="flex gap-3 py-2.5 border-b border-dashed border-line">
                  <Clock size={16} className="mt-0.5 text-muted shrink-0" />
                  <div className="flex-1 text-sm"><p><span className="font-medium">Scheduled:</span> {TEMPLATE_NAME[s.template_key] ?? s.template_key} message</p><p className="text-xs text-muted">{fmtDay(s.send_at, tz)} at {fmtTime(s.send_at, tz)}</p></div>
                </li>
              ))}
              {timeline.map((a) => {
                const Icon = ICON[a.kind as keyof typeof ICON] ?? Cog;
                const meta = (a.meta ?? {}) as { auto?: boolean; why?: string };
                return (
                  <li key={a.id} className="flex gap-3 py-2.5 border-b border-line last:border-0">
                    <Icon size={16} className="mt-0.5 text-muted shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm whitespace-pre-line break-words">{a.body}</p>
                      <p className="text-xs text-muted mt-0.5">
                        {fmtDateTime(a.created_at, tz)}
                        {a.kind === "call" && a.status ? ` · ${a.status === "reached" ? "Talked" : a.status === "voicemail" ? "Left voicemail" : a.status === "no_answer" ? "No answer" : a.status}` : ""}
                        {meta.auto ? " · automatic" : a.created_by ? ` · ${owners[a.created_by] ?? "staff"}` : ""}
                        {a.status === "not_sent" && <span className="text-amber-700"> · not sent{meta.why ? ` (${meta.why})` : ""}</span>}
                        {a.status === "failed" && <span className="text-red-600"> · failed</span>}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Contact" />
            <dl className="px-5 pb-5 text-sm space-y-2">
              <div className="flex justify-between gap-3"><dt className="text-muted">Phone</dt><dd>{p.phone ? <a className="underline" href={`tel:${p.phone}`}>{prettyPhone(p.phone as string)}</a> : "–"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Email</dt><dd className="truncate">{p.email ? <a className="underline" href={`mailto:${p.email}`}>{p.email as string}</a> : "–"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Texts OK</dt><dd>{p.sms_opt_in ? `Yes · ${p.sms_opt_in_source ?? ""} ${p.sms_opt_in_at ? new Date(p.sms_opt_in_at as string).toLocaleDateString("en-US", { timeZone: tz }) : ""}` : "No"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted">Email offers OK</dt><dd>{p.email_opt_in ? "Yes" : "No"}</dd></div>
              <div className="flex justify-between gap-3 items-center"><dt className="text-muted">Owner</dt><dd><OwnerSelect leadId={lead.id} value={lead.owner_user_id} staff={staff} /></dd></div>
              {lead.owner_user_id && !owners[lead.owner_user_id] && <p className="text-xs text-amber-700">The owner is no longer on staff. Pick someone new.</p>}
            </dl>
          </Card>
          <Card>
            <CardHeader title="Where they came from" />
            <dl className="px-5 pb-5 text-sm space-y-2">
              <div className="flex justify-between gap-3"><dt className="text-muted">Source</dt><dd>{lead.source ?? "–"}</dd></div>
              {ref && <div className="flex justify-between gap-3"><dt className="text-muted">Referred by</dt><dd><Link href={`/admin/people/${ref.id}`} className="underline inline-flex items-center gap-1"><Gift size={14} />{ref.first_name} {ref.last_name}</Link></dd></div>}
              {Object.entries(utm).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted">UTM {k}</dt><dd className="truncate">{v}</dd></div>)}
            </dl>
          </Card>
          <Card>
            <CardHeader title="About them" />
            <div className="px-5 pb-5"><LeadInfoForm leadId={lead.id} interest={lead.interest} goal={lead.goal} source={lead.source} bestTime={lead.best_time} /></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
