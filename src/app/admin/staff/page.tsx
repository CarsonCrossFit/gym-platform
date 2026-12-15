import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PlanGate } from "@/components/plan-gate";
import { Card, CardHeader, PageHeader, Avatar, Badge, Tabs, Notice, Empty } from "@/components/ui";
import { ROLE_LABEL, type Role } from "@/lib/types";
import { money } from "@/lib/utils";
import { localDate, fmtYmd, addDays } from "@/lib/time";
import { WORK_LABEL, hoursLabel, lineQty, UNIT_LABEL, type PaySummary } from "@/lib/payroll";
import { InviteForm, RoleControls } from "./staff-client";
import { HoursReview, AddHoursForm, PayrollActions, PaySettingsForm, type PendingRow } from "./pay-client";
import { ChevronLeft, ChevronRight, ShieldAlert } from "lucide-react";

export const metadata = { title: "Staff" };

type Sp = { tab?: string; day?: string };

export default async function StaffPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const tab = ["team", "hours", "payroll", "settings"].includes(sp.tab ?? "") ? sp.tab! : "team";
  const { count: pendingN } = await supabase.from("time_entries").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("status", "pending");
  const people = await teamPeople(ctx.gymId);

  return (
    <>
      <PageHeader title="Staff" subtitle="Your team, their hours and pay. Classes from the schedule log themselves; the person who actually coached (including subs) gets paid." />
      <Tabs base="/admin/staff" active={tab} tabs={[
        { key: "team", label: "Team", count: people.length },
        { key: "hours", label: "Hours to approve", count: pendingN ?? 0 },
        { key: "payroll", label: "Payroll" },
        { key: "settings", label: "Pay settings" },
      ]} />
      <div className="mt-5">
        {tab === "team" && <Team ctx={ctx} people={people} today={today} />}
        {tab === "hours" && <Hours gymId={ctx.gymId} people={people} today={today} tz={tz} />}
        {tab === "payroll" && <PlanGate feature="payroll"><Payroll gymId={ctx.gymId} day={sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today} today={today} isOwner={ctx.role === "owner"} /></PlanGate>}
        {tab === "settings" && <Card><CardHeader title="Pay settings" subtitle="Pay periods, who sees pay, and account codes for exports." /><PaySettingsForm rules={ctx.settings.rules} isOwner={ctx.role === "owner"} /></Card>}
      </div>
    </>
  );
}

type TeamPerson = { id: string; name: string; photo_url: string | null; login: { id: string; user_id: string; role: Role; email: string | null } | null; title: string | null; active: boolean; certs: { name: string; expires_on: string | null }[] };

/** Everyone with a staff login, plus people tagged coach / staff (e.g. imported coaches without a login yet). */
async function teamPeople(gymId: string): Promise<TeamPerson[]> {
  const supabase = await supabaseServer();
  const [logins, tagged, profiles, certs] = await Promise.all([
    supabase.from("gym_users").select("id, user_id, role, email, person_id").eq("gym_id", gymId).neq("role", "member"),
    supabase.from("people").select("id, first_name, last_name, photo_url").eq("gym_id", gymId).overlaps("tags", ["staff", "coach"]).is("archived_at", null),
    supabase.from("staff_profiles").select("person_id, title, is_active").eq("gym_id", gymId),
    supabase.from("certifications").select("person_id, name, expires_on").eq("gym_id", gymId),
  ]);
  const ids = new Set([...(tagged.data ?? []).map((p) => p.id), ...(logins.data ?? []).map((l) => l.person_id).filter(Boolean) as string[]]);
  const missing = [...ids].filter((id) => !(tagged.data ?? []).some((p) => p.id === id));
  const extra = missing.length ? (await supabase.from("people").select("id, first_name, last_name, photo_url").in("id", missing)).data ?? [] : [];
  return [...(tagged.data ?? []), ...extra].map((p) => {
    const prof = (profiles.data ?? []).find((x) => x.person_id === p.id);
    const l = (logins.data ?? []).find((x) => x.person_id === p.id);
    return {
      id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), photo_url: p.photo_url,
      login: l ? { id: l.id, user_id: l.user_id, role: l.role as Role, email: l.email } : null,
      title: prof?.title ?? null, active: prof?.is_active ?? true,
      certs: (certs.data ?? []).filter((c) => c.person_id === p.id),
    };
  }).concat((logins.data ?? []).filter((l) => !l.person_id).map((l) => ({
    // a login with no person record (shouldn't happen for new invites): still listed so its role can be managed
    id: `login:${l.id}`, name: l.email ?? "Staff login", photo_url: null, login: { id: l.id, user_id: l.user_id, role: l.role as Role, email: l.email },
    title: null, active: true, certs: [],
  }))).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

function certBadge(certs: { name: string; expires_on: string | null }[], today: string) {
  const expired = certs.filter((c) => c.expires_on && c.expires_on < today);
  const soon = certs.filter((c) => c.expires_on && c.expires_on >= today && c.expires_on <= addDays(today, 30));
  if (expired.length) return <Badge tone="red">{expired[0].name} expired</Badge>;
  if (soon.length) return <Badge tone="yellow">{soon[0].name} expires {fmtYmd(soon[0].expires_on!, { month: "short", day: "numeric" })}</Badge>;
  if (!certs.length) return <Badge>No certifications on file</Badge>;
  return <Badge tone="green">Certs current</Badge>;
}

function Team({ ctx, people, today }: { ctx: { role: Role; userId: string }; people: TeamPerson[]; today: string }) {
  return (
    <div className="grid lg:grid-cols-3 gap-6">
      <Card className="lg:col-span-2">
        <CardHeader title="Team" subtitle="Open someone for their profile, certifications, availability, pay rates and hours." />
        <ul className="divide-y divide-line">
          {people.map((t) => (
            <li key={t.id} className={`px-5 py-3 flex flex-wrap items-center gap-3 ${t.active ? "" : "opacity-60"}`}>
              <Avatar name={t.name} src={t.photo_url} />
              <Link href={t.id.startsWith("login:") ? "#" : `/admin/staff/${t.id}`} className="flex-1 min-w-0 group" aria-disabled={t.id.startsWith("login:") || undefined}>
                <p className="font-medium group-hover:underline">{t.name}{t.login?.user_id === ctx.userId && <span className="text-muted font-normal"> (you)</span>}</p>
                <p className="text-xs text-muted">{[t.title, t.login ? t.login.email : "No login yet", t.active ? null : "Not on the team"].filter(Boolean).join(" · ")}</p>
              </Link>
              {certBadge(t.certs, today)}
              {!t.login ? <Badge>No login</Badge> : t.login.role === "owner" || t.login.user_id === ctx.userId ? <Badge tone="brand">{ROLE_LABEL[t.login.role]}</Badge>
                : <RoleControls id={t.login.id} role={t.login.role} canOwner={ctx.role === "owner"} />}
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-6">
        <InviteForm canOwner={ctx.role === "owner"} />
        <Card className="p-5 text-sm space-y-2">
          <p className="font-semibold">What each role can do</p>
          <p><span className="font-medium">Manager:</span> everything except owner settings, deleting data and (unless you allow it in Pay settings) seeing staff pay.</p>
          <p><span className="font-medium">Front desk / Sales:</span> people, leads, check-in, selling, attendance reports. Never revenue.</p>
          <p><span className="font-medium">Coach:</span> coach app, rosters, notes, their own hours and pay. Never the gym&apos;s dollar amounts.</p>
        </Card>
      </div>
    </div>
  );
}

async function Hours({ gymId, people, today, tz }: { gymId: string; people: TeamPerson[]; today: string; tz: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("time_entries").select("id, person_id, work_type, source, work_date, started_at, ended_at, minutes, note, people(first_name, last_name)")
    .eq("gym_id", gymId).eq("status", "pending").order("work_date").limit(200);
  const t = (s: string) => new Date(s).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const rows: PendingRow[] = (data ?? []).map((e) => {
    const p = e.people as unknown as { first_name: string; last_name: string };
    return {
      id: e.id, who: `${p.first_name} ${p.last_name}`, what: WORK_LABEL[e.work_type] ?? e.work_type, note: e.note,
      when: `${fmtYmd(e.work_date)}${e.started_at ? `, ${t(e.started_at)}${e.ended_at ? `–${t(e.ended_at)}` : " (still clocked in)"}` : ""}`,
      length: e.ended_at || !e.started_at ? hoursLabel(e.minutes) : "open",
    };
  });
  const open = rows.filter((r) => r.length === "open");
  return (
    <div className="grid lg:grid-cols-3 gap-6">
      <Card className="lg:col-span-2">
        <CardHeader title="Waiting for approval" subtitle="Clock-ins and hours staff added. Classes, PT and intros from the schedule don't need approval." />
        {rows.length === 0 ? <Empty title="All caught up" body="No hours waiting." /> : <HoursReview rows={rows.filter((r) => r.length !== "open")} />}
        {open.length > 0 && <p className="px-5 py-3 text-sm text-muted border-t border-line">Still clocked in: {open.map((o) => o.who).join(", ")}. You can approve these after they clock out.</p>}
      </Card>
      <Card>
        <CardHeader title="Add hours for someone" subtitle="Hours you add are approved right away." />
        <AddHoursForm people={people.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))} today={today} />
      </Card>
    </div>
  );
}

async function Payroll({ gymId, day, today, isOwner }: { gymId: string; day: string; today: string; isOwner: boolean }) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("payroll_summary", { p_gym: gymId, p_day: day });
  if (error || !data) return <Notice tone="red" title="Payroll couldn't load">{error?.message}</Notice>;
  const p = data as PaySummary;
  const ended = p.ends_on < today;
  const missing = p.staff.filter((s) => s.missing_rate);
  const blockers = !ended ? "You can approve once the period ends." : p.pending > 0 ? `${p.pending} hour entr${p.pending === 1 ? "y is" : "ies are"} waiting for approval first.` : null;
  const range = `${fmtYmd(p.starts_on, { month: "short", day: "numeric" })} – ${fmtYmd(p.ends_on, { month: "short", day: "numeric", year: "numeric" })}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/admin/staff?tab=payroll&day=${addDays(p.starts_on, -1)}`} scroll={false} className="grid h-10 w-10 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="Previous pay period"><ChevronLeft size={18} /></Link>
        <p className="font-semibold text-lg">{range}</p>
        <Link href={`/admin/staff?tab=payroll&day=${addDays(p.ends_on, 1)}`} scroll={false} className="grid h-10 w-10 place-items-center rounded-lg border border-line hover:bg-bg" aria-label="Next pay period"><ChevronRight size={18} /></Link>
        <Badge tone={p.status === "open" ? (ended ? "yellow" : "gray") : p.status === "approved" ? "green" : "blue"}>
          {p.status === "open" ? (ended ? "Ready to approve" : "In progress") : p.status === "approved" ? "Approved" : "Sent to payroll"}
        </Badge>
        {!(p.starts_on <= today && today <= p.ends_on) && <Link href="/admin/staff?tab=payroll" className="text-sm text-brand-strong font-medium ml-1">Current period</Link>}
      </div>
      {!p.sees_all && <Notice tone="blue" title="You see only your own pay">The owner can let managers see staff pay in Pay settings.</Notice>}
      {missing.length > 0 && <Notice tone="yellow" title={`No pay rate set for ${missing.map((s) => s.name).join(", ")}`}>Their work is counted but not priced. Add a rate on their profile.</Notice>}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader title="Pay summary" subtitle={`${hoursLabel(p.total_minutes)} worked · ${money(p.total_cents ?? 0)} total`} />
          {p.staff.length === 0 ? <Empty title="Nothing in this period" body="Classes show up here after they finish." /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted border-y border-line"><th className="px-5 py-2 font-medium">Person / work</th><th className="px-3 py-2 font-medium">Done</th><th className="px-3 py-2 font-medium">Rate</th><th className="px-5 py-2 font-medium text-right">Pay</th></tr></thead>
                {p.staff.map((s) => (
                  <tbody key={s.person_id} className="border-b border-line">
                    <tr className="bg-bg/60">
                      <th scope="row" className="px-5 py-2 text-left font-semibold"><Link href={`/admin/staff/${s.person_id}`} className="hover:underline">{s.name}</Link>
                        {s.employment === "1099" && <span className="ml-2 text-xs font-normal text-muted">1099</span>}
                        {s.pending > 0 && <span className="ml-2"><Badge tone="yellow">{s.pending} waiting</Badge></span>}</th>
                      <td className="px-3 py-2 text-muted">{hoursLabel(s.minutes)}</td><td />
                      <td className="px-5 py-2 text-right font-semibold tabular-nums">{money(s.amount_cents ?? 0)}</td>
                    </tr>
                    {s.lines.map((l) => (
                      <tr key={l.work_type}>
                        <td className="px-5 py-1.5 pl-9">{WORK_LABEL[l.work_type] ?? l.work_type}</td>
                        <td className="px-3 py-1.5 text-muted">{lineQty(l)}</td>
                        <td className="px-3 py-1.5 text-muted">{l.rate_cents == null ? <span className="inline-flex items-center gap-1 text-amber-700"><ShieldAlert size={14} />No rate</span> : `${money(l.rate_cents)} ${UNIT_LABEL[l.unit ?? ""] ?? ""}`}</td>
                        <td className="px-5 py-1.5 text-right tabular-nums">{l.amount_cents == null ? "—" : money(l.amount_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          )}
        </Card>
        <Card className="p-5 h-fit space-y-4">
          <div>
            <p className="font-semibold">Send to payroll</p>
            <p className="text-sm text-muted mt-0.5">The app doesn&apos;t run payroll. Approve the period, download the file, then upload it (or copy the numbers) in Gusto, ADP or QuickBooks.</p>
          </div>
          <PayrollActions day={p.starts_on} status={p.status} canApprove={p.sees_all} canExport={p.sees_all} blockers={blockers} />
          {p.approved_at && <p className="text-xs text-muted">Approved {new Date(p.approved_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{p.exported_at ? ` · sent ${new Date(p.exported_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</p>}
          {isOwner && <p className="text-xs text-muted">Pay period and who sees pay: <Link href="/admin/staff?tab=settings" className="underline">Pay settings</Link></p>}
        </Card>
      </div>
    </div>
  );
}
