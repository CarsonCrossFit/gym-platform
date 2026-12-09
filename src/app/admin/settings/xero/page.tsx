import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, Notice, buttonClass } from "@/components/ui";
import { siteUrl } from "@/lib/site";
import { money } from "@/lib/utils";
import { xeroCodes } from "@/lib/reports";
import { mappingProblems, xeroConfigured, xeroRedirectUri, xeroStatus } from "@/lib/xero";
import { RunButton, XeroSettingsForm } from "./xero-client";

export const metadata = { title: "Xero" };

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-surface border border-line px-1.5 py-0.5 text-[13px] break-all text-ink">{children}</code>;
const when = (iso: string | null | undefined, tz: string) => iso ? new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never";
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export default async function XeroPage({ searchParams }: { searchParams: Promise<{ msg?: string; ok?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  const tz = ctx.settings.contact?.timezone || "America/Los_Angeles";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const configured = xeroConfigured();
  const isOwner = ctx.role === "owner";
  const conn = await xeroStatus(ctx.gymId);
  const rules = ctx.settings.rules as Record<string, unknown>;
  const supabase = await supabaseServer();
  const { data: days } = conn
    ? await supabase.from("xero_sync_days").select("day, status, total_cents, error, lines, synced_at").eq("gym_id", ctx.gymId).neq("status", "empty").order("day", { ascending: false }).limit(31)
    : { data: [] };
  const problems = conn ? mappingProblems(xeroCodes(rules), conn.accounts ?? []) : [];
  const needsClearing = conn && !(conn.accounts ?? []).some((a) => /clearing/i.test(a.name));

  return (
    <div className="space-y-4 max-w-3xl">
      {sp.ok && <Notice tone="green" title={sp.ok} />}
      {sp.msg && <Notice tone="red" title={sp.msg} />}

      <Card>
        <CardHeader title="Xero live sync" subtitle="Each night, yesterday's money in goes to Xero as one manual journal: sales, refunds, Stripe fees and what lands in your clearing accounts. If a day changes later (a refund), its journal is updated, never doubled."
          action={<Badge tone={conn ? (conn.status === "connected" ? "green" : "red") : "gray"}>{conn ? (conn.status === "connected" ? "Connected" : "Connect again") : "Not connected"}</Badge>} />
        <div className="px-5 pb-5 space-y-3 text-sm">
          {conn ? (
            <>
              <p>Sending to <b data-testid="xero-org">{conn.tenant_name}</b>. Last checked {when(conn.last_sync_at, tz)}.</p>
              {conn.status !== "connected" && <Notice tone="red" title="Xero needs you to connect again">{conn.last_error}</Notice>}
              {conn.status === "connected" && conn.last_error && <Notice tone="red" title="The last send had a problem">{conn.last_error}</Notice>}
              {problems.length > 0 && <Notice tone="red" title="Fix the accounts below before anything is sent">{problems.join(" ")}</Notice>}
              <div className="flex flex-wrap gap-3 items-start">
                {conn.status === "connected" && <RunButton which="sync" label="Sync now" variant="primary" testId="xero-sync" />}
                {isOwner && conn.status !== "connected" && <a href="/api/xero/connect" className={buttonClass("primary")}>Connect Xero again</a>}
                {isOwner && <RunButton which="disconnect" label="Disconnect" confirmText="Disconnect Xero? Nothing more will be sent. Journals already in Xero stay there." />}
              </div>
            </>
          ) : configured ? (
            isOwner ? (
              <div className="space-y-2">
                <p>Press the button, sign in to Xero, pick <b>your business</b> and press Allow. You&apos;ll come straight back here.</p>
                <a href="/api/xero/connect" className={buttonClass("primary")} data-testid="xero-connect">Connect Xero</a>
              </div>
            ) : <p>Ask the owner to connect Xero.</p>
          ) : (
            <details open className="rounded-xl border border-line bg-bg">
              <summary className="cursor-pointer select-none min-h-11 flex items-center px-3 font-medium text-ink">One-time setup (about 5 minutes, free)</summary>
              <ol className="list-decimal pl-8 pr-3 pb-3 space-y-1.5 text-ink/90">
                <li>Open <a className="underline" href="https://developer.xero.com/app/manage" target="_blank" rel="noreferrer">developer.xero.com/app/manage</a> and sign in with your normal Xero login.</li>
                <li>Press <b>New app</b>. Name: anything, like &ldquo;{ctx.gymName} sync&rdquo;. Integration type: <b>Web app</b>. Company or application URL: <Code>{siteUrl()}</Code>.</li>
                <li>Redirect URI: <Code>{xeroRedirectUri()}</Code>. Tick the terms and press <b>Create app</b>.</li>
                <li>Open <b>Configuration</b>. Copy the <b>Client id</b>, then press <b>Generate a secret</b> and copy it.</li>
                <li>In Vercel &gt; your project &gt; Settings &gt; Environment Variables, add <Code>XERO_CLIENT_ID</Code> and <Code>XERO_CLIENT_SECRET</Code>. Redeploy (Deployments &gt; ⋯ &gt; Redeploy).</li>
                <li>Come back here and press <b>Connect Xero</b>.</li>
              </ol>
              <p className="px-3 pb-3 text-muted">Xero&apos;s free Starter plan covers this (up to 5 connected businesses). Until then, Reports &gt; Daily summary for Xero has a file you can import by hand.</p>
            </details>
          )}
        </div>
      </Card>

      {conn && (
        <Card>
          <CardHeader title="What gets sent" subtitle="The account lists come from your Xero chart of accounts. Bank accounts are left out because Xero doesn't allow them in journals."
            action={<RunButton which="reload" label="Reload accounts" />} />
          {needsClearing && (
            <div className="px-5 pb-3">
              <Notice tone="blue" title="Tip: add a Stripe clearing account in Xero">
                Chart of accounts &gt; Add account: type <b>Current Asset</b>, name &ldquo;Stripe clearing&rdquo;, any free code (like 1320). Then Reload accounts and pick it for Stripe clearing. Stripe payouts in your bank feed are then matched to it.
              </Notice>
            </div>
          )}
          <XeroSettingsForm rules={rules} accounts={conn.accounts ?? []} today={today} />
        </Card>
      )}

      {conn && (
        <Card>
          <CardHeader title="Sent to Xero" subtitle="The last 31 days with money in. Sample data is never sent." />
          <div className="px-5 pb-5">
            {(days ?? []).length === 0 ? <p className="text-sm text-muted">Nothing sent yet. Days with money in show up here the morning after.</p> : (
              <ul className="divide-y divide-line text-sm" data-testid="xero-days">
                {(days ?? []).map((d) => {
                  const st = (d.lines as { status?: string } | null)?.status;
                  return (
                    <li key={d.day} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1" data-day={d.day} data-status={d.status}>
                      <span className="w-28 font-medium">{dayLabel(d.day)}</span>
                      <span className="w-24 tabular-nums">{money(d.total_cents)}</span>
                      {d.status === "synced" && <Badge tone="green">{st === "POSTED" ? "Posted" : "Draft in Xero"}</Badge>}
                      {d.status === "voided" && <Badge>Removed (no money left)</Badge>}
                      {d.status === "failed" && <><Badge tone="red">Not sent</Badge><span className="text-red-700 basis-full sm:basis-auto">{d.error}</span></>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
