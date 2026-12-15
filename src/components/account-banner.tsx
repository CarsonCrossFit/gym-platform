import Link from "@/components/link";
import { Eye, Clock, AlertTriangle, Megaphone } from "lucide-react";
import { exitSupport } from "@/lib/account-actions";
import { trialDaysLeft } from "@/lib/plan";
import type { GymContext } from "@/lib/context";

/** One strip above every staff page: support visit, trial countdown, unpaid software bill, or a platform notice. */
export function AccountBanner({ ctx, notice }: { ctx: GymContext; notice?: string | null }) {
  const base = "mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-4 py-2.5 text-sm";
  if (ctx.support)
    return (
      <div className={`${base} bg-amber-100 text-amber-900`} data-testid="support-banner">
        <Eye size={16} className="shrink-0" />
        <span className="flex-1 min-w-0">You&apos;re looking at <b>{ctx.gymName}</b> as support. Nothing can be changed here.</span>
        <form action={exitSupport}>
          <button className="rounded-lg bg-amber-900 px-3 h-8 text-xs font-semibold text-white">Leave support view</button>
        </form>
      </div>
    );
  const owner = ctx.role === "owner";
  const a = ctx.account;
  if ((owner && a.status === "past_due") || a.read_only)
    return (
      <div className={`${base} bg-red-50 text-red-800`} data-testid="account-banner" data-status={a.status} data-paused={a.read_only ? "1" : "0"}>
        <AlertTriangle size={16} className="shrink-0" />
        <span className="flex-1 min-w-0">
          {a.status === "past_due" ? "The last payment for your gym software didn't go through." : "Your gym software account is paused, so these screens are look-only."}
          {" "}Your members&apos; bookings and payments keep working{owner ? "." : ". Ask the owner to fix billing."}
        </span>
        {owner && <Link href="/admin/settings/plan" className="font-semibold underline">{a.status === "past_due" || a.status === "read_only" ? "Fix billing" : "Choose a plan"}</Link>}
      </div>
    );
  const days = trialDaysLeft(a);
  if (owner && days !== null)
    return (
      <div className={`${base} bg-brand-soft text-brand-strong`} data-testid="account-banner" data-status="trial">
        <Clock size={16} className="shrink-0" />
        <span className="flex-1 min-w-0">
          Free trial: <b>{days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`}</b> on the {a.plan_name} plan.
        </span>
        <Link href="/admin/settings/plan" className="font-semibold underline">Choose a plan</Link>
      </div>
    );
  if (notice)
    return (
      <div className={`${base} bg-surface border border-line text-ink`} data-testid="platform-notice">
        <Megaphone size={16} className="shrink-0 text-brand-strong" />
        <span className="flex-1 min-w-0">{notice}</span>
      </div>
    );
  return null;
}
