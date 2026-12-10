import { requireContext, ADMIN } from "@/lib/context";
import { Card, CardHeader, Badge, Notice } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { StatCard } from "@/components/stat-card";
import { switchProgress, type SwitchStatus } from "@/lib/billing-switch";
import { cardsReady } from "@/lib/stripe";
import { siteUrl } from "@/lib/site";
import { money } from "@/lib/utils";
import { addDays } from "@/lib/billing-rules";
import { GoLiveTabs } from "../tabs";
import { Run, SwitchDateForm } from "../client";
import { buildSwitchList, matchCards, sendLinks } from "../actions";
import { RowActions } from "./row-actions";

export const metadata = { title: "Moving payments" };
export const maxDuration = 300;

const TONE: Record<SwitchStatus, "green" | "blue" | "gray" | "red" | "yellow"> = { scheduled: "green", invited: "blue", waiting: "gray", failed: "red", skipped: "yellow" };
const LABEL: Record<SwitchStatus, string> = { scheduled: "Moved", invited: "Link sent", waiting: "Waiting", failed: "Problem", skipped: "Skipped" };
const md = (ymd: string | null) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—");

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink/90">{children}</ol>;
}

export default async function PaymentsPage() {
  const ctx = await requireContext(ADMIN);
  const isOwner = ctx.role === "owner";
  const p = await switchProgress(ctx.gymId);
  const stripeOn = await cardsReady(ctx.gymId);
  const open = p.waiting + p.invited + p.failed;
  const locked = p.scheduled > 0;
  const kiloOffSoon = p.switchDate && p.today >= addDays(p.switchDate, -3);

  return (
    <div className="space-y-5">
      <GoLiveTabs active="payments" />

      <PhoneFold header title="How moving payments works" subtitle="Members keep their plan, price and billing day. Nobody is charged twice.">
        <div className="px-5 pb-5 space-y-4 text-sm">
          <p>Kilo takes card payments through <b>Stripe</b>, so your members&apos; cards already sit in a Stripe account Kilo set up for you. This app uses its own Stripe account. There are two ways to get members paying here:</p>
          <details open className="rounded-xl border border-line bg-bg">
            <summary className="cursor-pointer select-none min-h-11 flex items-center gap-2 px-3 font-semibold">1. Copy the cards, Stripe to Stripe <Badge tone="green">Recommended</Badge></summary>
            <div className="px-3 pb-3 space-y-2">
              <p className="text-muted">Stripe can copy every customer and saved card from one Stripe account to another. Card numbers never pass through this app or through you, and most copies finish within a few hours.</p>
              <Steps>
                <li>In this app&apos;s Stripe account (the one whose keys are in Vercel), find the account ID: it starts with <code>acct_</code> and is shown under Settings in the Stripe Dashboard.</li>
                <li>Try signing in at dashboard.stripe.com with the email you use for Kilo payments. If you can see your Kilo members there, open <b>Customers &gt; Copy customers &gt; Copy all customers</b>, paste the <code>acct_</code> ID, and confirm.</li>
                <li>If you can&apos;t get in (Kilo manages the account for you), email Kilo support: <i>&ldquo;Please share all my customers with Stripe account acct_… using Stripe&apos;s Copy customers tool in your Connect dashboard.&rdquo;</i></li>
                <li>In this app&apos;s Stripe account, open <b>Customers</b>, click the pending copy request, and press <b>Accept</b>.</li>
                <li>Once Stripe says the copy is done, come back here and press <b>Use cards copied from Kilo</b>. Each member is matched to their card by email, phone or name, and their first charge here is booked on their usual Kilo day.</li>
              </Steps>
              <p className="text-xs text-muted">Bank-account (ACH) payers copy too, as long as you tick Stripe&apos;s box confirming you have their permission to debit their account.</p>
            </div>
          </details>
          <details className="rounded-xl border border-line bg-bg">
            <summary className="cursor-pointer select-none min-h-11 flex items-center px-3 font-semibold">2. Ask members to re-confirm their card</summary>
            <div className="px-3 pb-3 space-y-2 text-muted">
              <p>For anyone the copy missed, or if Kilo won&apos;t do the copy. Each member gets an email (and a text if they agreed to texts) with a secure link to add their card on Stripe&apos;s page. Nothing is charged that day.</p>
              <p>Reminders go out after 3 and 7 days. After 10 days the front desk gets a task to call, with a link to take the card at the desk.</p>
            </div>
          </details>
          <p><b>Either way:</b> pick a switch date at the start of a billing cycle (the 1st is easiest). Kilo bills everything due before it; this app bills everything from it on, on each member&apos;s usual day. Then stop auto-billing in Kilo from that date. Kilo support can tell you the quickest way to do that for everyone at once.</p>
        </div>
      </PhoneFold>

      {!stripeOn && <Notice tone="yellow" title="Card payments aren't connected yet">You can pick the date and build the list now. Moving cards needs Stripe (Settings &gt; Connections).</Notice>}
      {kiloOffSoon && open > 0 && <Notice tone="red" title={`The switch date is ${md(p.switchDate)}`}>{open} membership{open === 1 ? " hasn't" : "s haven't"} moved yet. If Kilo stops billing on the switch date, they won&apos;t be charged anywhere until they add a card here. Send reminders, or take cards at the desk.</Notice>}

      <Card className="p-5 space-y-4">
        <h3 className="font-bold">Step 1: switch date</h3>
        {isOwner ? <SwitchDateForm current={p.switchDate} min={addDays(p.today, 1)} locked={locked} /> : <p className="text-sm">{p.switchDate ? md(p.switchDate) : "Not set yet (the owner sets it)."}</p>}
        {locked && <p className="text-xs text-muted">Locked because {p.scheduled} membership{p.scheduled === 1 ? " is" : "s are"} already booked on it.</p>}
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-bold">Step 2: move each member</h3>
            <p className="text-sm text-muted">The list is every membership still billed in Kilo (from your last Kilo import).</p>
          </div>
          {isOwner && <Run action={buildSwitchList} label={p.total ? "Refresh the list" : "Build the list"} testId="switch-build" />}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard className="border-0 bg-subtle" label="Moved" value={`${p.scheduled} of ${p.total}`} hint={`${money(p.monthlyScheduled)} of ${money(p.monthlyTotal)} a month`} />
          <StatCard className="border-0 bg-subtle" label="Link sent" value={p.invited} hint="Waiting for them to add a card" />
          <StatCard className="border-0 bg-subtle" label="Not started" value={p.waiting} hint="No card found and no link yet" />
          <StatCard className="border-0 bg-subtle" label="Problems" value={p.failed} tone={p.failed ? "down" : undefined} hint={p.failed ? "See the list below" : "None"} />
        </div>
        {isOwner && p.total > 0 && (
          <div className="flex flex-wrap gap-4 items-start">
            <Run action={matchCards.bind(null, true)} label="Use cards copied from Kilo" busyLabel="Matching cards…" variant="primary" testId="switch-match" />
            <Run action={sendLinks.bind(null, undefined)} label={`Send links to everyone not moved (${open})`} busyLabel="Sending…" testId="switch-invite"
              confirmText={`Email (and text, where they agreed) ${open} membership holder(s) a link to add their card?`} />
          </div>
        )}
        {isOwner && p.total > 0 && <p className="text-xs text-muted">&ldquo;Use cards copied from Kilo&rdquo; also emails each matched member a short note that their billing is moving and nothing changes.</p>}
      </Card>

      {p.rows.length > 0 && (
        <Card>
          <CardHeader title="Members" subtitle="Sorted by the day their first payment here is due." />
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="switch-table">
              <thead><tr className="text-left text-muted border-b border-line">
                <th className="py-2 px-5 font-medium">Member</th><th className="py-2 pr-3 font-medium">Plan</th><th className="py-2 pr-3 font-medium text-right">Price</th>
                <th className="py-2 pr-3 font-medium">Kilo next bill</th><th className="py-2 pr-3 font-medium">First charge here</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-5 font-medium" />
              </tr></thead>
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.membershipId} className="border-b border-line last:border-0 align-top" data-status={r.status} data-name={r.name}>
                    <td className="py-2.5 px-5"><a href={`/admin/people/${r.personId}`} className="font-medium hover:underline">{r.name}</a></td>
                    <td className="py-2.5 pr-3">{r.plan}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{money(r.cents)}</td>
                    <td className="py-2.5 pr-3">{md(r.kiloNext)}</td>
                    <td className="py-2.5 pr-3" data-first={r.first}>{r.status === "skipped" ? "—" : md(r.first)}{!r.kiloNext && r.status !== "skipped" && <span className="block text-xs text-amber-700">No Kilo date: check it</span>}</td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge>
                      {r.status === "scheduled" && r.method && <span className="block text-xs text-muted mt-0.5">{r.method === "copied" ? "Copied card" : r.method === "desk" ? "At the desk" : "Member added card"}</span>}
                      {r.status === "invited" && r.reminders > 0 && <span className="block text-xs text-muted mt-0.5">{Math.min(r.reminders, 2)} reminder{r.reminders === 1 ? "" : "s"}{r.reminders >= 3 ? ", desk task made" : ""}</span>}
                      {r.error && r.status !== "scheduled" && <span className="block text-xs text-red-600 mt-0.5 max-w-56">{r.error}</span>}
                    </td>
                    <td className="py-2.5 pr-5">{isOwner && <RowActions membershipId={r.membershipId} status={r.status} link={`${siteUrl()}/switch/${r.token}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
