import { requireContext, ADMIN } from "@/lib/context";
import { Card, CardHeader, Badge } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { serviceChecks, type Check } from "@/lib/monitor";
import { supabaseAdmin } from "@/lib/supabase/server";
import { fmtDate, fmtDateTime, plainDates } from "@/lib/utils";
import { CheckCircle2, AlertTriangle, XCircle, MinusCircle } from "lucide-react";
import { Run } from "../go-live/client";
import { clearErrors, sendTestAlert, sendTestHealth } from "../go-live/actions";

export const metadata = { title: "Status" };
export const dynamic = "force-dynamic";

const ICON: Record<Check["state"], React.ReactNode> = {
  ok: <CheckCircle2 size={22} className="text-emerald-600 shrink-0" aria-label="Working" />,
  warn: <AlertTriangle size={22} className="text-amber-500 shrink-0" aria-label="Needs a look" />,
  down: <XCircle size={22} className="text-red-600 shrink-0" aria-label="Not working" />,
  off: <MinusCircle size={22} className="text-zinc-300 shrink-0" aria-label="Not connected" />,
};
const WORD: Record<Check["state"], string> = { ok: "Working", warn: "Needs a look", down: "Not working", off: "Not connected" };

export default async function StatusPage() {
  const ctx = await requireContext(ADMIN);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const isOwner = ctx.role === "owner";
  const admin = supabaseAdmin();
  const [checks, { data: errors }, { data: runs }, { data: reports }] = await Promise.all([
    serviceChecks(ctx.gymId),
    admin.from("app_errors").select("*").order("last_at", { ascending: false }).limit(25),
    admin.from("cron_runs").select("*").order("job"),
    admin.from("health_reports").select("week_start, sent_at, is_test, error, recipients").eq("gym_id", ctx.gymId).order("created_at", { ascending: false }).limit(6),
  ]);
  const worst = checks.some((c) => c.state === "down") ? "down" : checks.some((c) => c.state === "warn") ? "warn" : "ok";

  return (
    <div className="space-y-5">
      <Card className="p-5 flex items-center gap-3" data-testid="status-overall" data-state={worst}>
        {ICON[worst]}
        <div>
          <h2 className="text-lg font-bold">{worst === "ok" ? "Everything is working" : worst === "warn" ? "Working, with something to look at" : "Something isn't working"}</h2>
          <p className="text-sm text-muted">Checked just now. Reload the page to check again. Errors are emailed to the owner as they happen.</p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Services" />
        <ul className="divide-y divide-line">
          {checks.map((c) => (
            <li key={c.key} className="px-5 py-3.5 flex gap-3" data-check={c.key} data-state={c.state}>
              {ICON[c.state]}
              <div className="min-w-0">
                <p className="font-semibold">{c.label} <span className="font-normal text-sm text-muted">· {WORD[c.state]}</span></p>
                <p className="text-sm text-muted">{c.detail}{c.at ? ` ${fmtDateTime(c.at, tz)}.` : ""}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {isOwner && (
        <PhoneFold header title="Alerts and the weekly email" subtitle="Error alerts go to the owner's email straight away (at most once an hour per error). The health email goes out every Monday morning.">
          <div className="px-5 pb-5 flex flex-wrap gap-4">
            <Run action={sendTestAlert} label="Send a test alert" testId="test-alert" />
            <Run action={sendTestHealth} label="Send this week's health email now" testId="test-health" />
          </div>
          {!!reports?.length && (
            <ul className="px-5 pb-5 text-sm space-y-1" data-testid="health-history">
              {reports.map((r) => (
                <li key={`${r.week_start}${r.is_test}`} className="flex flex-wrap gap-2 items-center">
                  <Badge tone={r.sent_at ? "green" : "red"}>{r.sent_at ? "Sent" : "Not sent"}</Badge>
                  <span>Week of {fmtDate(r.week_start, tz)}{r.is_test ? " (test)" : ""}{r.sent_at ? `, ${fmtDateTime(r.sent_at, tz)}` : ""}{r.error ? `: ${r.error}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </PhoneFold>
      )}

      <PhoneFold header title="Nightly jobs">
        {!runs?.length ? <p className="px-5 pb-5 text-sm text-muted">No runs recorded yet. They run every night at about 4 AM Pacific.</p> : (
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.job} className="px-5 py-3 text-sm flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{r.job === "daily" ? "Nightly: billing, card reminders, Xero, health email" : r.job === "tick" ? "Every 5 minutes: reminders and messages" : r.job}</span>
                <span className="flex items-center gap-2 text-muted">
                  <Badge tone={r.ok === false ? "red" : r.ok ? "green" : "yellow"}>{r.ok === false ? "Failed" : r.ok ? "OK" : "Running"}</Badge>
                  {fmtDateTime(r.finished_at ?? r.started_at, tz)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PhoneFold>

      {isOwner && <PhoneFold header title="Recent errors" subtitle="Grouped: the same error counts up instead of repeating." action={isOwner && errors?.length ? <Run action={clearErrors} label="Clear list" size="sm" /> : undefined}>
        {!errors?.length ? <p className="px-5 pb-5 text-sm text-muted">No errors recorded.</p> : (
          <ul className="divide-y divide-line" data-testid="error-list">
            {errors.map((e) => (
              <li key={e.id} className="px-5 py-3 text-sm space-y-0.5">
                <p className="font-medium break-words">{plainDates(e.message, tz)}</p>
                <p className="text-muted text-xs">{e.path || e.route || e.kind} · {e.count}× · last {fmtDateTime(e.last_at, tz)}{e.emailed_at ? " · emailed" : ""}</p>
              </li>
            ))}
          </ul>
        )}
      </PhoneFold>}
    </div>
  );
}
