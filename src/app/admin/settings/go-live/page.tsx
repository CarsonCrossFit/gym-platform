import Link from "@/components/link";
import { PhoneFold } from "@/components/phone-fold";
import { requireContext, ADMIN } from "@/lib/context";
import { Card, CardHeader, Badge, Notice } from "@/components/ui";
import { goLiveChecklist, type GoLiveItem } from "@/lib/golive";
import { completeCheckout } from "@/lib/billing";
import { getStripe, stripeMode, withGymStripe, cardsReady } from "@/lib/stripe";
import { CheckCircle2, Circle, AlertCircle, ArrowRight } from "lucide-react";
import { Run, Tick, KiloTotalsForm } from "./client";
import { runTestCharge, setTick } from "./actions";
import { GoLiveTabs } from "./tabs";
import { supabaseAdmin } from "@/lib/supabase/server";

export const metadata = { title: "Go-live checklist" };

function Icon({ state }: { state: GoLiveItem["state"] }) {
  if (state === "ok") return <CheckCircle2 size={22} className="text-emerald-600 shrink-0" aria-label="Ready" />;
  if (state === "warn") return <AlertCircle size={22} className="text-amber-500 shrink-0" aria-label="Partly done" />;
  return <Circle size={22} className="text-zinc-300 shrink-0" aria-label="Not done" />;
}

export default async function GoLivePage({ searchParams }: { searchParams: Promise<{ test?: string; session_id?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  const isOwner = ctx.role === "owner";
  let testMsg: { tone: "green" | "yellow" | "red"; text: string } | null = null;
  if (sp.test === "cancelled") testMsg = { tone: "yellow", text: "Test charge cancelled. Nothing was charged." };
  else if (sp.session_id && getStripe()) {
    try {
      await withGymStripe(ctx.gymId, () => completeCheckout(sp.session_id!));
      const { data } = await supabaseAdmin().from("golive_items").select("detail").eq("gym_id", ctx.gymId).eq("key", "test_charge").maybeSingle();
      const d = (data?.detail ?? {}) as { livemode?: boolean; refund_status?: string };
      testMsg = d.refund_status
        ? { tone: d.livemode ? "green" : "yellow", text: d.livemode ? "The $1 charge went through and was refunded straight away. The refund shows on your card in 5 to 10 days." : "It worked in test mode (no real money). Run it again once the live keys are in." }
        : { tone: "yellow", text: "Stripe hasn't confirmed the payment yet. Refresh in a minute." };
    } catch (e) {
      testMsg = { tone: "red", text: `Couldn't finish the test: ${(e as Error).message}` };
    }
  }

  const { items, done, total, recon, switchDate } = await goLiveChecklist(ctx.gymId);
  const cardsOn = await cardsReady(ctx.gymId);
  const groups = [...new Set(items.map((i) => i.group))];
  const pct = Math.round((done / total) * 100);
  const firstOpen = groups.find((g) => items.some((i) => i.group === g && i.state !== "ok"));

  return (
    <div className="space-y-5">
      <GoLiveTabs active="checklist" />
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Go-live checklist</h2>
            <p className="text-sm text-muted">Everything to have in place before members move over from Kilo. The app checks most items itself; tick the rest as you do them.</p>
          </div>
          <p className="text-sm font-semibold" data-testid="golive-progress">{done} of {total} ready</p>
        </div>
        <div className="h-2 rounded-full bg-zinc-100 overflow-hidden" role="progressbar" aria-label="Go-live checklist done" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={pct === 100 ? "h-2 bg-emerald-500" : "h-2 bg-brand"} style={{ width: `${pct}%` }} />
        </div>
        {done === total && <Notice tone="green" title="Everything is green">You&apos;re ready to switch members over on {switchDate ?? "your switch date"}.</Notice>}
      </Card>
      {testMsg && <Notice tone={testMsg.tone} title="$1 test charge">{testMsg.text}</Notice>}

      {groups.map((g) => {
        const gi = items.filter((i) => i.group === g), left = gi.filter((i) => i.state !== "ok").length;
        return (
        <PhoneFold key={g} title={g} summary={left ? `${gi.length - left} of ${gi.length} ready` : "All ready"} defaultOpen={g === firstOpen}>
          <div className="max-sm:hidden"><CardHeader title={g} /></div>
          <ul className="divide-y divide-line">
            {items.filter((i) => i.group === g).map((i) => (
              <li key={i.key} className="px-5 py-4 flex gap-3" data-item={i.key} data-state={i.state}>
                <Icon state={i.state} />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-semibold leading-snug">{i.label}</p>
                  <p className="text-sm text-muted">{i.detail}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {i.href && <Link href={i.href} className="text-sm font-medium text-brand-strong inline-flex items-center gap-1 min-h-11">{i.hrefLabel ?? "Open"}<ArrowRight size={14} /></Link>}
                    {i.manual && isOwner && <Tick action={setTick.bind(null, i.key, !i.ticked)} on={!!i.ticked} label={i.ticked ? "Done (untick to undo)" : "Mark as done"} />}
                    {i.manual && !isOwner && i.ticked && <Badge tone="green">Ticked by the owner</Badge>}
                  </div>
                  {i.key === "test_charge" && isOwner && (
                    <div className="pt-1">
                      {cardsOn
                        ? <Run action={runTestCharge} label={stripeMode() === "live" ? "Run the $1 test" : "Run the $1 test (test mode)"} busyLabel="Opening Stripe…" testId="golive-test-charge" />
                        : <p className="text-sm text-muted">Connect Stripe first.</p>}
                      <p className="text-xs text-muted mt-1.5">You pay $1 with your own card on Stripe&apos;s page. The app refunds it straight away and doesn&apos;t count it as revenue. Stripe keeps its fee of about 33¢.</p>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </PhoneFold>
        );
      })}

      <PhoneFold id="reconciliation" title="Kilo vs here" summary={recon.ready ? "Counts from the Kilo files vs the app" : "After the final import"}>
        <div className="max-sm:hidden"><CardHeader title="Kilo vs here" subtitle="After the final import, the counts from the Kilo files should match what's in the app, line by line." /></div>
        <div className="px-5 pb-5 space-y-5">
          {!recon.ready ? (
            <p className="text-sm text-muted">{recon.oldFiles ? "Your earlier imports ran before this check existed. Run the members and memberships imports once more (it's safe: matching people are updated, never duplicated)." : "Import the Kilo members and memberships files (Settings > Import from Kilo), then come back here."}</p>
          ) : (
            <>
              <div>
                <h3 className="text-sm font-semibold mb-2">Memberships by plan and status</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="recon-memberships">
                    <thead><tr className="text-left text-muted border-b border-line"><th className="py-2 pr-3 font-medium">Plan</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium text-right">Kilo file</th><th className="py-2 pr-3 font-medium text-right">Here</th><th className="py-2 font-medium" /></tr></thead>
                    <tbody>
                      {recon.memberships.map((r) => (
                        <tr key={`${r.plan}|${r.status}`} className="border-b border-line last:border-0" data-ok={r.ok}>
                          <td className="py-2 pr-3">{r.plan}</td><td className="py-2 pr-3 capitalize">{r.status.replace("_", " ")}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{r.kilo}</td><td className="py-2 pr-3 text-right tabular-nums">{r.here}</td>
                          <td className="py-2">{r.ok ? <Badge tone="green">Match</Badge> : <Badge tone="red">{r.here > r.kilo ? `${r.here - r.kilo} extra` : `${r.kilo - r.here} missing`}</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold mb-2">Members by status</h3>
                <table className="w-full text-sm max-w-md" data-testid="recon-people">
                  <thead><tr className="text-left text-muted border-b border-line"><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium text-right">Kilo file</th><th className="py-2 pr-3 font-medium text-right">Here</th><th className="py-2 font-medium" /></tr></thead>
                  <tbody>
                    {recon.people.map((r) => (
                      <tr key={r.status} className="border-b border-line last:border-0" data-ok={r.ok}>
                        <td className="py-2 pr-3 capitalize">{r.status.replace("_", " ")}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{r.kilo}</td><td className="py-2 pr-3 text-right tabular-nums">{r.here}</td>
                        <td className="py-2">{r.ok ? <Badge tone="green">Match</Badge> : <Badge tone="red">{r.here > r.kilo ? `${r.here - r.kilo} extra` : `${r.kilo - r.here} missing`}</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!recon.matches && <p className="text-sm text-muted">A line that doesn&apos;t match usually means a row was skipped (see the import&apos;s problem list), a person was added or edited by hand after the import, or Kilo used a different spelling of a plan. Fix it and run that import again.</p>}
            </>
          )}
          <div className="grid sm:grid-cols-2 gap-4 pt-1">
            <div className="rounded-lg bg-subtle p-3 text-sm space-y-1">
              <p><span className="text-muted">Paying members here:</span> <b data-testid="recon-paying">{recon.here.paying ?? 0}</b>{recon.kiloActive !== null && <> · <span className="text-muted">Kilo says:</span> <b>{recon.kiloActive}</b> {recon.kiloActive === recon.here.paying ? <Badge tone="green">Match</Badge> : <Badge tone="red">Differs</Badge>}</>}</p>
              <p><span className="text-muted">Visits imported:</span> {recon.here.attendance ?? 0} · <span className="text-muted">Leads:</span> {recon.here.leads ?? 0}</p>
              <p><span className="text-muted">Still billed in Kilo:</span> {recon.here.kilo_billed ?? 0}</p>
            </div>
            <KiloTotalsForm current={recon.kiloActive} />
          </div>
        </div>
      </PhoneFold>
    </div>
  );
}
