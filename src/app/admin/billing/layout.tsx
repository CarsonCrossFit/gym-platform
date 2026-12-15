import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { PageHeader, Notice, ButtonLink, Badge } from "@/components/ui";
import { stripeMode } from "@/lib/stripe";
import { BillingNav } from "./nav";

export default async function BillingLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(DESK);
  const mode = stripeMode();
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  return (
    <>
      <PageHeader
        title={<span className="inline-flex items-center gap-2">Billing {mode === "test" && <Badge tone="yellow">Test mode</Badge>}</span>}
        subtitle="Payments, renewals, failed cards and freezes. Stripe is the source of truth; everything here mirrors it."
      />
      {mode === "off" && (
        <div className="mb-4">
          <Notice tone="blue" title="Card payments aren't connected yet" action={isAdmin ? <ButtonLink href="/admin/settings/connections" variant="outline">How to connect Stripe</ButtonLink> : undefined}>
            You can still build plans and record cash payments. Plans are added to Stripe automatically once it&apos;s connected.
          </Notice>
        </div>
      )}
      <BillingNav isAdmin={isAdmin} />
      <div className="mt-5">{children}</div>
      <p className="mt-8 text-xs text-muted">Need something Stripe-specific? <Link className="underline" href={mode === "live" ? "https://dashboard.stripe.com" : "https://dashboard.stripe.com/test"} target="_blank">Open the Stripe dashboard</Link>.</p>
    </>
  );
}
