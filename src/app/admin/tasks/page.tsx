import Link from "@/components/link";
import { CallButton } from "@/components/call-button";
import { ShowMore } from "@/components/show-more";
import { TaskSections } from "./sections";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Avatar, Empty, RiskDot } from "@/components/ui";
import { localDate, zonedTime, addDays, fmtTime, fmtDay } from "@/lib/time";
import { prettyPhone, money, cn, plainDates } from "@/lib/utils";
import { TaskButtons, ReachedOut, IntroButtons } from "./client";
import { Phone, MessageSquareText, PartyPopper, CalendarClock, UserPlus, HeartPulse, CreditCard, ListChecks } from "lucide-react";

export const metadata = { title: "My tasks" };

type P = { id: string; first_name: string; last_name: string; phone: string | null; photo_url?: string | null };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const everyone = sp.who === "all";
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const startToday = zonedTime(today, "00:00", tz).toISOString();
  const endToday = zonedTime(addDays(today, 1), "00:00", tz).toISOString();
  const d7 = new Date(Date.now() - 7 * 86400000).toISOString();
  const d3 = new Date(Date.now() - 3 * 86400000).toISOString();

  let tq = supabase.from("activities").select("id, body, due_at, task_type, assigned_to, person_id, people(id, first_name, last_name, phone, photo_url, status)")
    .eq("gym_id", ctx.gymId).eq("kind", "task").is("done_at", null).lt("due_at", endToday).order("due_at").limit(100);
  if (!everyone) tq = tq.or(`assigned_to.eq.${ctx.userId},assigned_to.is.null`);
  let nq = supabase.from("leads").select("id, created_at, source, interest, owner_user_id, people!leads_person_id_fkey(id, first_name, last_name, phone, photo_url, archived_at)")
    .eq("gym_id", ctx.gymId).eq("stage", "new").is("last_contact_at", null).order("created_at", { ascending: false }).limit(50);
  if (!everyone) nq = nq.or(`owner_user_id.eq.${ctx.userId},owner_user_id.is.null`);

  const [{ data: tasks }, { data: fresh }, { data: intros }, { data: risky }, { data: pastDue }, { data: recent }, { data: leadIds }] = await Promise.all([
    tq, nq,
    supabase.from("appointments").select("id, starts_at, status, people(id, first_name, last_name, phone, photo_url)").eq("gym_id", ctx.gymId).eq("kind", "intro").in("status", ["booked"]).gte("starts_at", startToday).lt("starts_at", endToday).order("starts_at"),
    supabase.from("people").select("id, first_name, last_name, phone, photo_url, risk, last_visit_at").eq("gym_id", ctx.gymId).in("risk", ["red", "yellow"]).in("status", ["active", "trial", "past_due"]).is("archived_at", null).not("tags", "cs", "{staff}").order("risk").order("last_visit_at", { ascending: true, nullsFirst: true }).limit(60),
    supabase.from("memberships").select("id, person_id, price_cents, dunning_started_at, plans(name), people!memberships_person_id_fkey(id, first_name, last_name, phone, photo_url)").eq("gym_id", ctx.gymId).eq("status", "past_due").limit(50),
    supabase.from("activities").select("person_id, created_at").eq("gym_id", ctx.gymId).in("kind", ["call", "text", "email", "note"]).gte("created_at", d7),
    supabase.from("leads").select("id, person_id").eq("gym_id", ctx.gymId),
  ]);
  const lastTouch = new Map<string, string>();
  for (const a of recent ?? []) if (!lastTouch.has(a.person_id) || lastTouch.get(a.person_id)! < a.created_at) lastTouch.set(a.person_id, a.created_at);
  const leadOf = new Map((leadIds ?? []).map((l) => [l.person_id, l.id]));
  const href = (pid: string) => (leadOf.has(pid) ? `/admin/leads/${leadOf.get(pid)}` : `/admin/people/${pid}`);
  // "reach out fast": leads from the last 24 hours go on top (newest first) so they never sit behind "Show more"
  const d1 = new Date(Date.now() - 86400000).toISOString();
  const freshAll = (fresh ?? []).filter((l) => !(l.people as unknown as { archived_at: string | null }).archived_at);
  // (loaded newest first so a long backlog never pushes today's leads off the list)
  const freshRows = [...freshAll.filter((l) => l.created_at >= d1), ...freshAll.filter((l) => l.created_at < d1).reverse()];
  const atRisk = (risky ?? []).filter((p) => !lastTouch.has(p.id)).slice(0, 15);
  const payments = (pastDue ?? []).filter((m) => !(lastTouch.get(m.person_id) && lastTouch.get(m.person_id)! > d3));
  const taskRows = (tasks ?? []).filter((t) => t.people);
  const overdue = taskRows.filter((t) => t.due_at && t.due_at < startToday).length;
  const total = taskRows.length + freshRows.length + (intros?.length ?? 0) + atRisk.length + payments.length;

  return (
    <div>
      <PageHeader title="My tasks today" subtitle={total === 0 ? "You're all caught up." : `${total} thing${total === 1 ? "" : "s"} to do${overdue ? ` · ${overdue} overdue` : ""}`}
        actions={<div className="inline-flex rounded-xl border border-line bg-surface p-1 text-sm">
          <Link href="/admin/tasks" className={cn("px-3 h-8 rounded-lg inline-flex items-center font-medium", !everyone && "bg-ink text-white")}>Mine</Link>
          <Link href="/admin/tasks?who=all" className={cn("px-3 h-8 rounded-lg inline-flex items-center font-medium", everyone && "bg-ink text-white")}>Everyone</Link>
        </div>} />
      {total === 0 && <Empty icon={<PartyPopper />} title="Nothing left for today" body="New leads, follow-ups, members to check on and failed payments show up here." />}
      <TaskSections tabs={[
        { key: "leads", label: "New leads", count: freshRows.length },
        { key: "intros", label: "Intros", count: intros?.length ?? 0 },
        { key: "follow", label: "Follow-ups", count: taskRows.length },
        { key: "checkon", label: "Check on", count: atRisk.length },
        { key: "payments", label: "Payments", count: payments.length },
      ].filter((t) => t.count > 0)}>
        {freshRows.length > 0 && (
          <Section k="leads" icon={<UserPlus size={18} />} title="New leads to contact" subtitle="Reach out fast. Leads called in the first 5 minutes book far more often.">
            {freshRows.map((l) => {
              const p = l.people as unknown as P;
              const mins = Math.round((Date.now() - new Date(l.created_at).getTime()) / 60000);
              return <Row key={l.id} p={p} href={`/admin/leads/${l.id}`} late={mins > 60 * 24} why={`${l.source ?? "Lead"}${l.interest ? ` · ${l.interest}` : ""} · came in ${mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} days`} ago`}
                action={<ReachedOut personId={p.id} label="Called" body="Called (from My tasks)" />} />;
            })}
          </Section>
        )}
        {(intros?.length ?? 0) > 0 && (
          <Section k="intros" icon={<CalendarClock size={18} />} title="Intros today">
            {intros!.map((a) => {
              const p = a.people as unknown as P;
              return <Row key={a.id} p={p} href={href(p.id)} why={`Intro at ${fmtTime(a.starts_at, tz)}`} action={<IntroButtons id={a.id} />} />;
            })}
          </Section>
        )}
        {taskRows.length > 0 && (
          <Section k="follow" icon={<ListChecks size={18} />} title="Follow-ups" subtitle={everyone ? "Everyone's follow-ups due today or overdue" : "Yours and unassigned, due today or overdue"}>
            {taskRows.map((t) => {
              const p = t.people as unknown as P;
              const late = !!t.due_at && t.due_at < startToday;
              return <Row key={t.id} p={p} href={href(p.id)} late={late} why={`${plainDates(t.body, tz)}${late && t.due_at ? ` · due ${fmtDay(t.due_at, tz)}` : ""}`} action={<TaskButtons id={t.id} />} />;
            })}
          </Section>
        )}
        {atRisk.length > 0 && (
          <Section k="checkon" icon={<HeartPulse size={18} />} title="Members to check on" subtitle="Slipping or not coming in, and nobody's reached out in the last week.">
            {atRisk.map((p) => (
              <Row key={p.id} p={p} href={`/admin/people/${p.id}`} dot={p.risk}
                why={p.last_visit_at ? `Last in ${Math.round((Date.now() - new Date(p.last_visit_at).getTime()) / 86400000)} days ago` : "No visits yet"}
                action={<ReachedOut personId={p.id} label="Reached out" body="Checked in with them (from My tasks)" />} />
            ))}
          </Section>
        )}
        {payments.length > 0 && (
          <Section k="payments" icon={<CreditCard size={18} />} title="Failed payments" subtitle="Their card didn't go through. A friendly call fixes most of these.">
            {payments.map((m) => {
              const p = m.people as unknown as P;
              const days = m.dunning_started_at ? Math.round((Date.now() - new Date(m.dunning_started_at).getTime()) / 86400000) : null;
              return <Row key={m.id} p={p} href={`/admin/people/${p.id}?tab=billing`} late={(days ?? 0) >= 7}
                why={`${(m.plans as unknown as { name: string } | null)?.name ?? "Membership"} · ${money(m.price_cents)}${days != null ? ` · failed ${days} day${days === 1 ? "" : "s"} ago` : ""}`}
                action={<ReachedOut personId={p.id} label="Called" body="Called about their payment (from My tasks)" />} />;
            })}
          </Section>
        )}
      </TaskSections>
    </div>
  );
}

function Section({ k, icon, title, subtitle, children }: { k: string; icon: React.ReactNode; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <Card data-sec={k}>
      <CardHeader title={<span className="inline-flex items-center gap-2">{icon}{title}</span>} subtitle={subtitle && <span className="max-sm:hidden">{subtitle}</span>} />
      <ShowMore className="divide-y divide-line" first={5} noun="more">{children}</ShowMore>
    </Card>
  );
}

function Row({ p, href, why, action, late, dot }: { p: P; href: string; why: string; action: React.ReactNode; late?: boolean; dot?: string }) {
  return (
    <li className={cn("px-4 sm:px-5 py-2.5 sm:py-3 flex flex-wrap items-center gap-x-3 gap-y-2", late && "bg-red-50/60")}>
      <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} />
      <div className="flex-1 min-w-[180px]">
        <Link href={href} className="font-medium hover:underline inline-flex items-center gap-2">{p.first_name} {p.last_name}{dot && <RiskDot risk={dot} />}</Link>
        <p className={cn("text-sm", late ? "text-red-700 font-medium" : "text-muted")}>{late && "Overdue · "}{why}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <CallButton personId={p.id} name={`${p.first_name} ${p.last_name}`.trim()} phone={p.phone} className="size-11 sm:size-9 rounded-lg border border-line-strong inline-flex items-center justify-center hover:bg-subtle" aria-label={`Call ${p.first_name} at ${prettyPhone(p.phone)}`}><Phone size={16} /></CallButton>
        {p.phone && <a href={`sms:${p.phone}`} className="size-11 sm:size-9 rounded-lg border border-line-strong inline-flex items-center justify-center hover:bg-bg" aria-label={`Text ${p.first_name}`}><MessageSquareText size={16} /></a>}
        {action}
      </div>
    </li>
  );
}
