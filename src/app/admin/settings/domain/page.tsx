import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge } from "@/components/ui";
import { CopyField } from "@/components/dialog";
import { PlanGate } from "@/components/plan-gate";
import { gymSubdomain, hostingConnected, type DnsRecord } from "@/lib/domains";
import { fmtDateTime } from "@/lib/utils";
import { AddDomain, DomainButtons } from "./client";

export const metadata = { title: "Web address" };

/** The gym's own web address: the free one that comes with the app, and an optional domain the gym owns. */
export default async function DomainPage() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const sub = gymSubdomain(ctx.gymSlug);
  const { data } = await supabase.from("gym_domains").select("id, domain, status, records, last_error, last_checked_at, verified_at").eq("gym_id", ctx.gymId).order("created_at");
  const rows = (data ?? []) as { id: string; domain: string; status: string; records: DnsRecord[]; last_error: string | null; last_checked_at: string | null; verified_at: string | null }[];
  return (
    <div className="space-y-4">
      <Card data-testid="gym-address">
        <CardHeader title="Your gym's address" subtitle="Members and new leads can use this to open your gym's page, book an intro and sign in. It always shows your name, logo and colors." />
        <div className="px-5 pb-5 text-sm space-y-2">
          {sub ? <>
            <p className="text-lg font-semibold break-all">{sub}</p>
            <CopyField value={`https://${sub}`} />
            <p className="text-muted">Short links that work on it: <b className="text-ink">/intro</b> (book an intro), <b className="text-ink">/pricing</b>, <b className="text-ink">/programs</b>, <b className="text-ink">/login</b>.</p>
          </> : <p className="text-muted">Your gym&apos;s own address (like <b className="text-ink">{ctx.gymSlug}.yourapp.com</b>) turns on once the software has its own domain. Your links below keep working in the meantime.</p>}
        </div>
      </Card>
      <PlanGate feature="custom_domain">
        <Card data-testid="custom-domains">
          <CardHeader title="Use a domain you own" subtitle="For example app.yourgym.com. Your website stays where it is; this adds one address that opens your gym in this app." />
          <div className="px-5 pb-5 space-y-4">
            {rows.map((r) => (
              <div key={r.id} className="rounded-xl border border-line p-4 space-y-3" data-domain={r.domain} data-status={r.status}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold break-all flex-1">{r.domain}</span>
                  <Badge tone={r.status === "active" ? "green" : r.status === "failed" ? "red" : "yellow"}>{r.status === "active" ? "Connected" : r.status === "failed" ? "Problem" : "Waiting for records"}</Badge>
                </div>
                {r.status === "active" ? (
                  <p className="text-sm text-muted">Live at <a className="font-medium text-ink underline" href={`https://${r.domain}`} target="_blank" rel="noreferrer">https://{r.domain}</a>{r.verified_at ? ` since ${fmtDateTime(r.verified_at)}` : ""}.</p>
                ) : r.status === "failed" ? (
                  <p className="text-sm text-red-800">{r.last_error ?? "Something went wrong. Remove it and add it again."}</p>
                ) : <>
                  {r.last_error && <p className="text-sm text-amber-900">{r.last_error}</p>}
                  <div className="text-sm">
                    <p className="font-medium">Add {r.records.length === 1 ? "this record" : "these records"} at your domain company (GoDaddy, Namecheap, Google/Squarespace Domains, Cloudflare…):</p>
                    <ol className="mt-1 list-decimal pl-5 text-muted space-y-0.5">
                      <li>Sign in there and open <b className="text-ink">DNS</b> (sometimes called &ldquo;DNS records&rdquo; or &ldquo;Manage DNS&rdquo;) for your domain.</li>
                      <li>Add each record below exactly as shown. If there&apos;s already a record with the same name, edit it instead.</li>
                      <li>On Cloudflare, set the little cloud to grey (&ldquo;DNS only&rdquo;).</li>
                      <li>Come back and press <b className="text-ink">Check now</b>. It can take a few minutes to a few hours.</li>
                    </ol>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" data-testid="dns-records">
                      <thead><tr className="text-left text-muted"><th className="py-1 pr-3">Type</th><th className="py-1 pr-3">Name / Host</th><th className="py-1">Value / Points to</th></tr></thead>
                      <tbody>{r.records.map((x, i) => <tr key={i} className="border-t border-line"><td className="py-2 pr-3 font-medium">{x.type}</td><td className="py-2 pr-3 font-mono">{x.name}</td><td className="py-2 font-mono break-all">{x.value}</td></tr>)}</tbody>
                    </table>
                  </div>
                  {r.last_checked_at && <p className="text-xs text-muted">Last checked {fmtDateTime(r.last_checked_at)}. We also check every night.</p>}
                </>}
                <DomainButtons id={r.id} domain={r.domain} canCheck={hostingConnected() && r.status !== "active"} />
              </div>
            ))}
            {rows.length < 3 && <AddDomain />}
          </div>
        </Card>
      </PlanGate>
    </div>
  );
}
