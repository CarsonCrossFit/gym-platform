import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Notice, buttonClass } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/utils";
import { Run } from "../go-live/client";
import { requestDeletion } from "@/lib/account-actions";
import Link from "@/components/link";
import { Download } from "lucide-react";

export const metadata = { title: "Your data" };
export const dynamic = "force-dynamic";

export default async function DataPage() {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const [{ data: a }, { count: billing }] = await Promise.all([
    supabase.from("gym_accounts").select("status, stripe_subscription_id, uses_platform_stripe, delete_requested_at, exported_at").eq("gym_id", ctx.gymId).maybeSingle(),
    supabase.from("memberships").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("billing", "stripe").in("status", ["active", "past_due", "frozen", "pending"]),
  ]);
  const platformGym = !a || a.uses_platform_stripe || a.status === "comped";
  const stopped = !!a && (a.status === "cancelled" || (["trial", "read_only"].includes(a.status) && !a.stripe_subscription_id));
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Download all your data" subtitle="Every member, membership, payment, booking, check-in, score, lead, message and store order, as spreadsheets in one .zip file." />
        <div className="px-5 pb-5 space-y-3">
          <p className="text-sm text-muted">Each file opens in Excel, Numbers or Google Sheets. Passwords and keys for other services aren&apos;t included, and card numbers are never stored here (they stay in Stripe).</p>
          <a href="/api/export" download className={buttonClass("primary")} data-testid="export-data"><Download size={16} />Download everything (.zip)</a>
          {a?.exported_at && <p className="text-xs text-muted" data-testid="export-last">Last downloaded {fmtDateTime(a.exported_at, tz)}</p>}
        </div>
      </Card>

      <Card data-testid="delete-gym" data-state={platformGym ? "platform" : a?.delete_requested_at ? "requested" : stopped ? "ready" : "active"}>
        <CardHeader title="Delete your gym" subtitle="Removes the gym, its members and all its history for good." />
        <div className="px-5 pb-5 space-y-3 text-sm">
          {platformGym ? (
            <p className="text-muted">This gym runs the platform, so it can&apos;t be deleted from here.</p>
          ) : a?.delete_requested_at ? (
            <>
              <Notice tone="red" title={`Deletion requested on ${fmtDate(a.delete_requested_at, tz)}`}>
                Your gym and all its data will be deleted within 30 days. Download anything you want to keep before then.
              </Notice>
              <Run action={requestDeletion.bind(null, true)} label="Withdraw the request" testId="delete-withdraw" />
            </>
          ) : !stopped ? (
            <p className="text-muted">First cancel your plan in <Link href="/admin/settings/plan" className="underline">Plan &amp; billing</Link>. You can download your data before or after, and you keep access until the end of the period you&apos;ve paid for.</p>
          ) : billing ? (
            <p className="text-muted" data-testid="delete-blocked">{billing} membership{billing === 1 ? " still bills" : "s still bill"} members&apos; cards through your Stripe account. Cancel {billing === 1 ? "it" : "them"} first so nobody keeps getting charged.</p>
          ) : (
            <>
              <p className="text-muted">We&apos;ll delete the gym, every member&apos;s details and all history within 30 days. Billing records we must keep by law are kept separately. This can&apos;t be undone once it&apos;s done.</p>
              <Run action={requestDeletion.bind(null, false)} label="Ask to delete my gym and all its data" variant="danger" testId="delete-request"
                confirmText="Ask for your gym and all its data to be deleted within 30 days? Download anything you want to keep first." />
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
