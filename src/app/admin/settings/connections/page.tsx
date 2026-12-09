import { requireContext, ADMIN } from "@/lib/context";
import { Card, Badge } from "@/components/ui";
import { TestEmailButton } from "./test-button";
export const metadata = { title: "Connections" };

function Row({ title, on, children, onLabel = "Connected", offLabel = "Not connected" }: { title: string; on: boolean; children: React.ReactNode; onLabel?: string; offLabel?: string }) {
  return (
    <Card className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">{title}</h3>
        <Badge tone={on ? "green" : "gray"}>{on ? onLabel : offLabel}</Badge>
      </div>
      <div className="text-sm text-muted space-y-2">{children}</div>
    </Card>
  );
}

export default async function Page() {
  await requireContext(ADMIN);
  const email = !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  const google = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "1";
  const stripe = !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  const stripeTest = process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_");
  return (
    <div className="space-y-4 max-w-2xl">
      <Row title="Email (Resend)" on={email}>
        <p>Sends invites, receipts and reminders from your own address. Until it&apos;s connected, invites give you a link to copy and send yourself.</p>
        {email ? <p>Sending from <span className="font-medium text-ink">{process.env.EMAIL_FROM}</span>.</p> : null}
        <TestEmailButton disabled={!email} />
      </Row>
      <Row title="Card payments (Stripe)" on={stripe} onLabel={stripeTest ? "Test mode" : "Live"}>
        <p>Charges memberships, packs and drop-ins, and handles failed-payment retries. In test mode no real money moves.</p>
      </Row>
      <Row title="Google sign-in" on={google} onLabel="On" offLabel="Off">
        <p>Adds a &ldquo;Continue with Google&rdquo; button on the sign-in page. People still need to be invited first, using the same email as their Google account.</p>
      </Row>
    </div>
  );
}
