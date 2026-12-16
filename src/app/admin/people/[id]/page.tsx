import Link from "@/components/link";
import { CallButton } from "@/components/call-button";
import { notFound } from "next/navigation";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, statusTone, RiskDot, Avatar, Tabs, Notice, ButtonLink, Empty } from "@/components/ui";
import { STATUS_LABEL, type Person, type PersonStatus } from "@/lib/types";
import { fmtDate, fmtDateTime, relDays, ageFrom, prettyPhone, money } from "@/lib/utils";
import { PersonForm } from "../person-form";
import { updatePerson } from "../actions";
import { NotesPanel } from "./notes-panel";
import { MessagesPanel } from "./messages-panel";
import { HouseholdPanel } from "./household-panel";
import { ProfileActions } from "./profile-actions";
import { BillingPanel } from "./billing-panel";
import { AttendancePanel } from "./attendance-panel";
import { MembershipActions, SellPlan, type PlanLite } from "./membership-actions";
import { cardOnFile, freezeStatus } from "@/lib/billing";
import { stripeMode, cardsReady } from "@/lib/stripe";
import { Mail, Phone, MessageSquareText, Cake, ShieldAlert, FileSignature, CreditCard, Download } from "lucide-react";
import { SetCrumb } from "@/components/breadcrumbs";
import { LIFECYCLE } from "@/lib/crm-text";
import { testsFor } from "@/lib/youth";
import { localDate } from "@/lib/time";
import { AthleteReport, type TestRow } from "@/components/youth/athlete-report";
import { TestEntry, ShareReport } from "@/components/youth/test-entry";

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; created?: string }> }) {
  const ctx = await requireContext(DESK);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = sp.tab ?? "overview";
  const supabase = await supabaseServer();
  const { data: person } = await supabase.from("people").select("*").eq("id", id).eq("gym_id", ctx.gymId).single<Person>();
  if (!person) notFound();
  const { data: leadRow } = await supabase.from("leads").select("id, stage").eq("person_id", id).maybeSingle();
  const life = LIFECYCLE[(person as unknown as { lifecycle?: string }).lifecycle ?? ""];

  const [waiverStatus, memberships, checkins, checkinCount, activities, sigs, household, login, plansRes] = await Promise.all([
    supabase.from("people_waiver_status").select("*").eq("person_id", id).single(),
    supabase.from("memberships").select("*, plans(name, price_cents, interval), freezes(status, end_date)").eq("person_id", id).order("start_date", { ascending: false }),
    supabase.from("check_ins").select("id, checked_in_at, method, class_name").eq("person_id", id).order("checked_in_at", { ascending: false }).limit(tab === "attendance" ? 200 : 5),
    supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("person_id", id),
    supabase.from("activities").select("*").eq("person_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("waiver_signatures").select("id, template_version, signer_name, signer_relation, signed_at, ip").eq("person_id", id).order("signed_at", { ascending: false }),
    person.household_id
      ? supabase.from("households").select("id, name, payer_person_id, people!people_household_id_fkey(id, first_name, last_name, birthday, household_role, status, photo_url, email)").eq("id", person.household_id).single()
      : Promise.resolve({ data: null }),
    supabase.from("gym_users").select("role, invited_at").eq("person_id", id).maybeSingle(),
    supabase.from("plans").select("id, name, price_cents, interval, kind").eq("gym_id", ctx.gymId).eq("is_active", true).order("price_cents", { ascending: false }),
  ]);
  const plans = (plansRes.data ?? []) as PlanLite[];

  const name = `${person.preferred_name || person.first_name} ${person.last_name}`.trim();
  const age = ageFrom(person.birthday);
  const minor = age !== null && age < 18;
  const ws = waiverStatus.data?.waiver_status as string | undefined;
  const isStaffPerson = person.tags.includes("staff");
  const live = (memberships.data ?? []).find((m) => ["active", "frozen", "past_due"].includes(m.status));
  const freezeLeft = tab === "memberships" ? await freezeStatus((memberships.data ?? []).filter((m) => ["active", "frozen", "past_due"].includes(m.status)).map((m) => m.id), ctx.settings.rules) : new Map();
  const openTasks = (activities.data ?? []).filter((a) => a.kind === "task" && !a.done_at).length;
  const hh = household.data as null | { id: string; name: string; payer_person_id: string | null; people: { id: string; first_name: string; last_name: string; birthday: string | null; household_role: string; status: string; photo_url: string | null; email: string | null }[] };
  const guardian = hh?.people.find((p) => p.household_role === "adult" && p.id !== person.id);
  const canMoney = ctx.role !== "coach";
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "memberships", label: "Memberships", count: memberships.data?.length },
    { key: "attendance", label: "Attendance", count: checkinCount.count ?? 0 },
    { key: "billing", label: "Billing" },
    { key: "waivers", label: "Waivers" },
    { key: "messages", label: "Messages" },
    { key: "notes", label: "Notes & tasks", count: openTasks || undefined },
    { key: "household", label: "Household" },
    ...(age !== null && age < 19 ? [{ key: "tests", label: "Athlete tests" }] : []),
    { key: "edit", label: "Edit" },
  ];

  return (
    <div className="space-y-5">
      <SetCrumb id={id} label={name} />
      {person.archived_at && <Notice tone="red" title="This profile is archived">{person.merged_into ? <>It was merged into <Link className="underline" href={`/admin/people/${person.merged_into}`}>another profile</Link>.</> : "It's hidden from lists and search."}</Notice>}
      {sp.created && <Notice tone="green" title={`${person.first_name} was added`}>Add a family member, a note, or have them sign the waiver below.</Notice>}

      {/* Header */}
      <Card className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <Avatar name={name} src={person.photo_url} size={64} />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{name}</h1>
              <Badge tone={statusTone[person.status]}>{STATUS_LABEL[person.status as PersonStatus]}</Badge>
              {["active", "past_due", "trial"].includes(person.status) && <RiskDot risk={person.risk} />}
              {life && person.status !== "lead" && <Badge tone={life.tone}>{life.label}</Badge>}
              {leadRow && <a href={`/admin/leads/${leadRow.id}`} className="text-xs font-medium underline text-muted">{person.status === "lead" ? "Open in pipeline" : "Lead history"}</a>}
              {login.data && <Badge tone="violet">{login.data.role === "member" ? "Has app login" : `Staff: ${login.data.role.replace("_", " ")}`}</Badge>}
              {(person as Person & { sms_opted_out_at?: string | null }).sms_opted_out_at && <Badge tone="red">Texts off (replied STOP)</Badge>}
              {(person as Person & { email_unsubscribed_at?: string | null }).email_unsubscribed_at && <Badge tone="yellow">Unsubscribed from emails</Badge>}
              {person.tags.map((t) => <Badge key={t}>{t}</Badge>)}
            </div>
            <p className="text-sm text-muted mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {live && <span>{(live.plans as { name: string } | null)?.name}</span>}
              {person.joined_on && <span>Member since {fmtDate(person.joined_on)}</span>}
              <span>Last visit {relDays(person.last_visit_at).toLowerCase()}</span>
              {age !== null && <span className="inline-flex items-center gap-1"><Cake size={13} />{age} years old</span>}
            </p>
          </div>
          <div className="flex gap-2">
            {person.phone && <a href={`sms:${person.phone}`} className="grid h-11 w-11 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="Text" title="Text"><MessageSquareText size={18} /></a>}
            <CallButton personId={person.id} name={`${person.first_name} ${person.last_name}`.trim()} phone={person.phone} className="grid h-11 w-11 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="Call" title="Call"><Phone size={18} /></CallButton>
            {person.email && <a href={`mailto:${person.email}`} className="grid h-11 w-11 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="Email" title="Email"><Mail size={18} /></a>}
            <ProfileActions personId={person.id} archived={!!person.archived_at} isAdmin={isAdmin} hasEmail={!!person.email} hasLogin={!!login.data || !!person.user_id} gymId={ctx.gymId} />
          </div>
        </div>
      </Card>

      {/* flags */}
      <div className="space-y-2">
        {!isStaffPerson && ws && ws !== "current" && person.status !== "lead" && (
          <Notice tone="yellow" title={ws === "outdated" ? "Waiver out of date" : "No waiver on file"} action={<ButtonLink size="sm" href={`/sign/${person.id}`}>Sign now on this device</ButtonLink>}>
            {ws === "outdated" ? `Signed version ${waiverStatus.data?.signed_version}; current is version ${waiverStatus.data?.current_version}. They'll be asked to re-sign before their next booking.` : "They'll be asked to sign before their first booking."}
            {minor && " A parent or guardian must sign."}
          </Notice>
        )}
        {minor && !guardian && <Notice tone="red" title="Minor without a guardian">Add a parent or guardian on the Household tab so they can sign and pay.</Notice>}
        {person.foundations_status === "required" && <Notice tone="blue" title="Foundations in progress" action={<ButtonLink size="sm" variant="outline" href="?tab=attendance">See progress</ButtonLink>}>They can book Foundations sessions; regular CrossFit classes unlock after 4.</Notice>}
        {person.injury_note && <Notice tone="blue" title="Injury / health note"><span className="inline-flex items-center gap-1"><ShieldAlert size={14} />{person.injury_note}</span></Notice>}
      </div>

      <Tabs tabs={tabs} active={tab} base={`/admin/people/${person.id}`} />

      {tab === "overview" && (
        <div className="grid lg:grid-cols-3 gap-5">
          <Card className="lg:col-span-2">
            <CardHeader title="Contact" />
            <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-4 px-5 pb-5 text-sm">
              <Item label="Email" value={person.email} />
              <Item label="Mobile" value={prettyPhone(person.phone)} />
              <Item label="Birthday" value={person.birthday ? fmtDate(person.birthday) : null} />
              <Item label="Address" value={[person.address_line1, person.city, person.state, person.postal_code].filter(Boolean).join(", ")} />
              <Item label="Emergency contact" value={person.emergency_name ? `${person.emergency_name}${person.emergency_relation ? ` (${person.emergency_relation})` : ""} · ${prettyPhone(person.emergency_phone)}` : null} />
              <Item label="Source" value={person.source} />
              <Item label="Email consent" value={person.email_opt_in ? `Yes, since ${fmtDate(person.email_opt_in_at)} (${person.email_opt_in_source ?? "unknown"})` : "No"} />
              <Item label="Text consent" value={person.sms_opt_in ? `Yes, since ${fmtDate(person.sms_opt_in_at)} (${person.sms_opt_in_source ?? "unknown"})` : "No"} />
              {person.kilo_id && <Item label="Kilo ID" value={person.kilo_id} />}
            </dl>
          </Card>
          <div className="space-y-5">
            <Card>
              <CardHeader title="Recent visits" action={<Link href={`?tab=attendance`} className="text-sm font-medium text-brand-strong">All</Link>} />
              {(checkins.data ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No visits yet.</p> : (
                <ul className="px-5 pb-4 space-y-2 text-sm">
                  {checkins.data!.slice(0, 5).map((c) => <li key={c.id} className="flex justify-between gap-2"><span>{c.class_name ?? "Visit"}</span><span className="text-muted">{fmtDate(c.checked_in_at)}</span></li>)}
                </ul>
              )}
            </Card>
            <Card>
              <CardHeader title="Latest notes" action={<Link href={`?tab=notes`} className="text-sm font-medium text-brand-strong">All</Link>} />
              {(activities.data ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No notes yet.</p> : (
                <ul className="px-5 pb-4 space-y-3 text-sm">
                  {activities.data!.slice(0, 3).map((a) => <li key={a.id}><p>{a.body}</p><p className="text-xs text-muted">{a.kind} · {fmtDate(a.created_at)}</p></li>)}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === "memberships" && (
        <Card>
          <CardHeader title="Memberships" subtitle={live ? undefined : "No current membership."} action={<SellPlan personId={person.id} plans={plans} hasCard={await cardOnFile(person.id)} stripeOn={await cardsReady(ctx.gymId)} />} />
          {(memberships.data ?? []).length === 0 ? <Empty icon={<CreditCard size={20} />} title="No memberships yet" body="Sell a plan to get them started." /> : (
            <ul className="divide-y divide-line">
              {memberships.data!.map((m) => {
                const plan = m.plans as { name: string; price_cents: number; interval: string } | null;
                const price = m.price_cents ?? plan?.price_cents;
                const billedBy = m.billing === "external" ? "Billed in Kilo" : m.billing === "cash" ? "Pays cash/check" : m.billing === "comp" ? "Comped" : m.billing === "stripe" ? "Card (Stripe)" : "";
                return (
                  <li key={m.id} className="px-5 py-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-48">
                      <p className="font-medium flex flex-wrap items-center gap-2">
                        {plan?.name ?? "Plan"}
                        <Badge tone={m.status === "active" ? "green" : m.status === "past_due" ? "red" : m.status === "pending" ? "yellow" : "gray"}>{m.status.replace("_", " ")}</Badge>
                        {m.booking_locked && <Badge tone="red">Booking locked</Badge>}
                        {m.cancel_effective_date && m.status !== "cancelled" && <Badge tone="yellow">Cancels {fmtDate(m.cancel_effective_date)}</Badge>}
                      </p>
                      <p className="text-xs text-muted mt-0.5">
                        {canMoney && price != null ? `${money(price)}${plan?.interval && plan.interval !== "once" ? `/${plan.interval}` : ""}${plan && m.price_cents != null && m.price_cents !== plan.price_cents ? " (their own price)" : ""} · ` : ""}{billedBy}
                        {m.start_date ? ` · started ${fmtDate(m.start_date)}` : ""}{m.end_date ? ` · ends ${fmtDate(m.end_date)}` : ""}
                        {m.next_bill_date && m.status !== "frozen" ? ` · next bill ${fmtDate(m.next_bill_date)}` : ""}{m.frozen_until ? ` · frozen until ${fmtDate(m.frozen_until)}` : ""}
                        {m.classes_remaining != null ? ` · ${m.classes_remaining} classes left` : ""}{m.cancel_reason ? ` · reason: ${m.cancel_reason}` : ""}
                      </p>
                    </div>
                    <MembershipActions
                      m={{ id: m.id, status: m.status, billing: m.billing, next_bill_date: m.next_bill_date, cancel_effective_date: m.cancel_effective_date, plan_name: plan?.name ?? "membership", price_cents: price ?? null,
                        frozen_until: m.frozen_until, end_date: m.end_date, classes_remaining: m.classes_remaining, plan_price_cents: plan?.price_cents ?? null,
                        freezes_note: (() => { const f = freezeLeft.get(m.id); return f ? `${f.left} of ${f.perYear} freezes left this year${!f.left && f.nextOpens ? ` (next opens ${fmtDate(f.nextOpens)})` : ""}` : null; })(),
                        freeze_end: ((m.freezes ?? []) as { status: string; end_date: string }[]).find((f) => f.status === "active" || f.status === "scheduled")?.end_date ?? null }}
                      plans={plans} maxWeeks={Number(ctx.settings.rules.freeze_max_weeks ?? 8)} isAdmin={isAdmin} testMode={stripeMode() !== "live"}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {tab === "attendance" && <AttendancePanel personId={person.id} gymId={ctx.gymId} tz={ctx.settings.contact.timezone || "America/Los_Angeles"} foundations={person.foundations_status ?? "not_required"} isStaff />}

      {tab === "billing" && <BillingPanel personId={person.id} isAdmin={isAdmin} />}

      {tab === "messages" && (
        <MessagesPanel ctx={ctx} personId={person.id} />
      )}

      {tab === "waivers" && (
        <Card>
          <CardHeader
            title="Waivers"
            subtitle={ws === "current" ? "Up to date" : ws === "outdated" ? "Out of date: needs to re-sign" : "Not signed yet"}
            action={<ButtonLink size="sm" href={`/sign/${person.id}`}><FileSignature size={15} />{ws === "current" ? "Sign again" : "Sign now"}</ButtonLink>}
          />
          {(sigs.data ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No signatures on file.</p> : (
            <ul className="divide-y divide-line">
              {sigs.data!.map((s) => (
                <li key={s.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-medium">Version {s.template_version || "(older)"} · signed by {s.signer_name}{s.signer_relation === "guardian" ? " (guardian)" : ""}</p>
                    <p className="text-xs text-muted">{fmtDateTime(s.signed_at)}{s.ip ? ` · IP ${s.ip}` : ""}</p>
                  </div>
                  <a href={`/api/waivers/${s.id}/pdf`} className="inline-flex items-center gap-1 font-medium text-brand-strong" target="_blank"><Download size={15} /> PDF</a>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "notes" && <NotesPanel personId={person.id} activities={activities.data ?? []} me={ctx.userId} />}

      {tab === "tests" && <TestsPanel personId={person.id} name={name} age={age} rules={ctx.settings.rules} tz={ctx.settings.contact.timezone || "America/Los_Angeles"} />}

      {tab === "household" && <HouseholdPanel person={person} household={hh} />}

      {tab === "edit" && (
        <Card className="p-5 max-w-3xl">
          <PersonForm action={updatePerson.bind(null, person.id)} person={person} submitLabel="Save changes" />
        </Card>
      )}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words">{value || <span className="text-muted font-normal">Not set</span>}</dd>
    </div>
  );
}

async function TestsPanel({ personId, name, age, rules, tz }: { personId: string; name: string; age: number | null; rules: Record<string, unknown>; tz: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("athlete_tests").select("tested_on, block, results, notes").eq("person_id", personId).order("tested_on");
  const tests = testsFor(rules);
  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-2 items-start">
      <Card className="p-5"><h2 className="font-semibold mb-3">Enter test results</h2><TestEntry personId={personId} tests={tests} today={localDate(new Date(), tz)} /></Card>
      <Card className="p-5 space-y-4"><AthleteReport name={name} age={age} tests={tests} rows={(data ?? []) as TestRow[]} compact /><ShareReport personId={personId} label="Share report with parents" /></Card>
    </div>
  );
}
