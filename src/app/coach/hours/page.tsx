import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, Notice } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { money } from "@/lib/utils";
import { localDate, fmtYmd, addDays } from "@/lib/time";
import { WORK_LABEL, hoursLabel, lineQty, type PaySummary } from "@/lib/payroll";
import { ClockButton, AddHoursForm, RemoveEntry, CertForm, RemoveButton } from "@/app/admin/staff/pay-client";

export const metadata = { title: "My hours" };

/** A staff member's own hours, clock in/out, pay summary and certifications. */
export default async function MyHours() {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  if (!ctx.personId) return <Notice title="Your login isn't linked to a staff profile yet">Ask the owner to invite you from Staff.</Notice>;
  const [cur, entries, certs, open] = await Promise.all([
    supabase.rpc("payroll_summary", { p_gym: ctx.gymId, p_day: today }),
    supabase.from("time_entries").select("id, work_type, source, work_date, minutes, status, note").eq("person_id", ctx.personId).gte("work_date", addDays(today, -30)).order("work_date", { ascending: false }).limit(60),
    supabase.from("certifications").select("id, name, expires_on").eq("person_id", ctx.personId).order("expires_on"),
    supabase.from("time_entries").select("started_at").eq("person_id", ctx.personId).eq("source", "clock").is("ended_at", null).maybeSingle(),
  ]);
  const p = cur.data as PaySummary | null;
  const prev = p ? (await supabase.rpc("payroll_summary", { p_gym: ctx.gymId, p_day: addDays(p.starts_on, -1) })).data as PaySummary | null : null;
  const me = (s: PaySummary | null) => s?.staff.find((x) => x.person_id === ctx.personId);
  const since = open.data?.started_at ? new Date(open.data.started_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }) : undefined;
  const range = (s: PaySummary) => `${fmtYmd(s.starts_on, { month: "short", day: "numeric" })} – ${fmtYmd(s.ends_on, { month: "short", day: "numeric" })}`;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">My hours</h1>
      <Card className="p-4"><ClockButton clockedIn={!!open.data} since={since} /><p className="text-xs text-muted mt-2">Classes you coach (and classes you sub) are added for you after they end. Clock in for anything else.</p></Card>

      {[p, prev].map((s, i) => s && (
        <PhoneFold key={s.starts_on} defaultOpen={i === 0} header title={i === 0 ? "This pay period" : "Last pay period"} subtitle={`${range(s)} · ${s.status === "open" ? (i === 0 ? "in progress" : "waiting for approval") : "approved"}`}>
          {!me(s) ? <p className="px-5 pb-5 text-sm text-muted">Nothing logged.</p> : (
            <div className="px-5 pb-4">
              <ul className="divide-y divide-line">
                {me(s)!.lines.map((l) => (
                  <li key={l.work_type} className="py-2 flex justify-between text-sm"><span>{WORK_LABEL[l.work_type]} <span className="text-muted">· {lineQty(l)}</span></span><span className="tabular-nums">{l.amount_cents == null ? "rate not set" : money(l.amount_cents)}</span></li>
                ))}
              </ul>
              <div className="flex justify-between font-semibold pt-2 border-t border-line"><span>{hoursLabel(me(s)!.minutes)}</span><span className="tabular-nums">{money(me(s)!.amount_cents ?? 0)}</span></div>
              {me(s)!.pending > 0 && <p className="text-xs text-amber-800 mt-2">{me(s)!.pending} entr{me(s)!.pending === 1 ? "y is" : "ies are"} waiting for approval and not counted yet.</p>}
            </div>
          )}
        </PhoneFold>
      ))}

      <PhoneFold header title="Add hours" subtitle="Forgot to clock in? Add it here. The owner or a manager approves it.">
        <AddHoursForm today={today} />
      </PhoneFold>

      <PhoneFold header title="Last 30 days">
        <ul className="divide-y divide-line border-t border-line">
          {(entries.data ?? []).length === 0 && <li className="px-5 py-3 text-sm text-muted">No hours yet.</li>}
          {(entries.data ?? []).map((e) => (
            <li key={e.id} className="px-4 py-2 flex items-center gap-2 text-sm">
              <span className="w-24 text-muted shrink-0">{fmtYmd(e.work_date)}</span>
              <span className="flex-1 min-w-0 truncate">{WORK_LABEL[e.work_type]}{e.note ? <span className="text-muted"> · {e.note}</span> : ""}</span>
              <span className="tabular-nums">{hoursLabel(e.minutes)}</span>
              <Badge tone={e.status === "pending" ? "yellow" : e.status === "rejected" ? "red" : "green"}>{e.status === "auto" ? "Schedule" : e.status}</Badge>
              {e.status === "pending" ? <RemoveEntry id={e.id} /> : <span className="w-10" />}
            </li>
          ))}
        </ul>
      </PhoneFold>

      <PhoneFold header title="My certifications" subtitle="You'll get a reminder 30 days before one expires.">
        <ul className="divide-y divide-line border-t border-line mb-4">
          {(certs.data ?? []).length === 0 && <li className="px-5 py-3 text-sm text-muted">None on file. Add your CPR and coaching certificates.</li>}
          {(certs.data ?? []).map((c) => (
            <li key={c.id} className="px-5 py-2 flex items-center gap-2">
              <span className="flex-1">{c.name}<span className="block text-xs text-muted">{c.expires_on ? `Expires ${fmtYmd(c.expires_on, { month: "short", day: "numeric", year: "numeric" })}` : "No expiry"}</span></span>
              {c.expires_on && c.expires_on < today ? <Badge tone="red">Expired</Badge> : c.expires_on && c.expires_on <= addDays(today, 30) ? <Badge tone="yellow">Soon</Badge> : null}
              <RemoveButton kind="cert" id={c.id} personId={ctx.personId!} label={`Remove ${c.name}`} />
            </li>
          ))}
        </ul>
        <CertForm personId={ctx.personId} />
      </PhoneFold>
    </div>
  );
}
