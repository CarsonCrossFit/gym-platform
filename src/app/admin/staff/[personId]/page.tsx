import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, PageHeader, Avatar, Badge, Notice } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { SetCrumb } from "@/components/breadcrumbs";
import { money } from "@/lib/utils";
import { localDate, fmtYmd, addDays } from "@/lib/time";
import { WORK_LABEL, UNIT_LABEL, hoursLabel, type PaySummary } from "@/lib/payroll";
import { ProfileForm, CertForm, RateForm, RemoveButton, RemoveEntry } from "../pay-client";
import { ResetTwoStepButton } from "@/components/reset-two-step";

export const metadata = { title: "Staff profile" };

export default async function StaffProfile({ params }: { params: Promise<{ personId: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { personId } = await params;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const { data: person } = await supabase.from("people").select("id, first_name, last_name, email, phone, photo_url, tags").eq("id", personId).eq("gym_id", ctx.gymId).maybeSingle();
  if (!person) notFound();
  const [prof, login, certs, rates, entries, pay] = await Promise.all([
    supabase.from("staff_profiles").select("*").eq("person_id", personId).maybeSingle(),
    supabase.from("gym_users").select("role, email, user_id").eq("person_id", personId).maybeSingle(),
    supabase.from("certifications").select("id, name, issued_on, expires_on").eq("person_id", personId).order("expires_on", { nullsFirst: false }),
    supabase.from("pay_rates").select("id, work_type, unit, rate_cents, effective_from").eq("person_id", personId).order("work_type").order("effective_from", { ascending: false }),
    supabase.from("time_entries").select("id, work_type, source, work_date, minutes, status, note").eq("person_id", personId).gte("work_date", addDays(today, -30)).order("work_date", { ascending: false }).limit(60),
    supabase.rpc("payroll_summary", { p_gym: ctx.gymId, p_day: today }),
  ]);
  const name = `${person.first_name} ${person.last_name}`.trim();
  const p = prof.data ?? { title: null, employment: "w2", payroll_id: null, is_active: true, availability: {} };
  const summary = pay.data as PaySummary | null;
  const uid = login.data?.user_id as string | null | undefined;
  const { data: ts } = uid ? await supabase.rpc("gym_two_step", { p_gym: ctx.gymId }) : { data: null };
  const phones = ((ts ?? []) as { user_id: string; factors: number }[]).find((r) => r.user_id === uid)?.factors ?? 0;
  const seesPay = !!summary?.sees_all;
  const mine = summary?.staff.find((s) => s.person_id === personId);
  // a rate is "current" if it's the newest one that has started for that work type
  const current = new Set<string>();
  for (const r of rates.data ?? []) if (r.effective_from <= today && ![...current].some((id) => (rates.data ?? []).find((x) => x.id === id)?.work_type === r.work_type)) current.add(r.id);

  return (
    <div className="space-y-6">
      <SetCrumb id={personId} label={name} />
      <PageHeader title={<span className="flex items-center gap-3"><Avatar name={name} src={person.photo_url} size={44} />{name}</span>}
        subtitle={[login.data ? login.data.role.replace("_", " ") : "No login yet", person.email].filter(Boolean).join(" · ")}
        actions={<Link href={`/admin/people/${personId}`} className="text-sm font-medium text-brand-strong">Open their member profile</Link>} />

      {uid && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3" data-testid="staff-two-step">
          <span className="flex-1 text-sm"><span className="font-medium">Two-step sign-in:</span> {phones ? `On (${phones} phone${phones === 1 ? "" : "s"})` : "Off"}</span>
          {phones > 0 && uid !== ctx.userId && <ResetTwoStepButton userId={uid} name={person.first_name} />}
        </div>
      )}
      <PhoneFold header title="Profile & availability"><ProfileForm personId={personId} p={{ title: p.title, employment: p.employment, payroll_id: p.payroll_id, is_active: p.is_active, availability: (p.availability ?? {}) as Record<string, string> }} /></PhoneFold>

      <PhoneFold header title="Certifications" subtitle="They get a reminder 30 days before one expires and again when it does; so do you.">
        <ul className="divide-y divide-line border-t border-line mb-4">
          {(certs.data ?? []).length === 0 && <li className="px-5 py-3 text-sm text-muted">None on file yet.</li>}
          {(certs.data ?? []).map((c) => {
            const expired = c.expires_on && c.expires_on < today, soon = c.expires_on && !expired && c.expires_on <= addDays(today, 30);
            return (
              <li key={c.id} className="px-5 py-2 flex items-center gap-3">
                <div className="flex-1"><p className="font-medium">{c.name}</p><p className="text-xs text-muted">{c.issued_on ? `Issued ${fmtYmd(c.issued_on, { month: "short", day: "numeric", year: "numeric" })} · ` : ""}{c.expires_on ? `Expires ${fmtYmd(c.expires_on, { month: "short", day: "numeric", year: "numeric" })}` : "No expiry"}</p></div>
                {expired ? <Badge tone="red">Expired</Badge> : soon ? <Badge tone="yellow">Expires soon</Badge> : <Badge tone="green">Current</Badge>}
                <RemoveButton kind="cert" id={c.id} personId={personId} label={`Remove ${c.name}`} />
              </li>
            );
          })}
        </ul>
        <CertForm personId={personId} />
      </PhoneFold>

      {seesPay ? (
        <PhoneFold header title="Pay rates" subtitle="A new rate with a later start date takes over from that day; past pay periods keep the old rate.">
          <ul className="divide-y divide-line border-t border-line mb-4">
            {(rates.data ?? []).length === 0 && <li className="px-5 py-3 text-sm text-muted">No rates yet. Their classes are counted but not priced until you add one.</li>}
            {(rates.data ?? []).map((r) => (
              <li key={r.id} className={`px-5 py-2 flex items-center gap-3 ${current.has(r.id) || r.effective_from > today ? "" : "opacity-55"}`}>
                <div className="flex-1"><p className="font-medium">{WORK_LABEL[r.work_type]}: {money(r.rate_cents)} {UNIT_LABEL[r.unit]}</p>
                  <p className="text-xs text-muted">{r.effective_from > today ? "Starts" : "Since"} {fmtYmd(r.effective_from, { month: "short", day: "numeric", year: "numeric" })}{!current.has(r.id) && r.effective_from <= today ? " · replaced" : ""}</p></div>
                <RemoveButton kind="rate" id={r.id} personId={personId} label={`Remove the ${WORK_LABEL[r.work_type].toLowerCase()} rate`} />
              </li>
            ))}
          </ul>
          <RateForm personId={personId} today={today} />
        </PhoneFold>
      ) : (
        <Notice tone="blue" title="Pay rates are hidden">The owner can let managers see staff pay in Staff &gt; Pay settings.</Notice>
      )}

      <PhoneFold header title="Hours, last 30 days" subtitle={mine && seesPay ? `This pay period so far: ${hoursLabel(mine.minutes)} · ${money(mine.amount_cents ?? 0)}` : undefined}
          action={<Link href="/admin/staff?tab=payroll" className="text-sm font-medium text-brand-strong">Payroll</Link>}>
        <ul className="divide-y divide-line border-t border-line">
          {(entries.data ?? []).length === 0 && <li className="px-5 py-3 text-sm text-muted">No hours in the last 30 days.</li>}
          {(entries.data ?? []).map((e) => (
            <li key={e.id} className="px-5 py-2 flex items-center gap-3 text-sm">
              <span className="w-28 text-muted">{fmtYmd(e.work_date)}</span>
              <span className="flex-1">{WORK_LABEL[e.work_type]}{e.note ? <span className="text-muted"> · {e.note}</span> : ""}</span>
              <span className="tabular-nums">{hoursLabel(e.minutes)}</span>
              <Badge tone={e.status === "approved" || e.status === "auto" ? "green" : e.status === "pending" ? "yellow" : "red"}>{e.status === "auto" ? "From schedule" : e.status}</Badge>
              {(e.source === "manual" || e.source === "clock") ? <RemoveEntry id={e.id} /> : <span className="w-10" />}
            </li>
          ))}
        </ul>
      </PhoneFold>
    </div>
  );
}
