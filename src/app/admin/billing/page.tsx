import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Billing" };
export default function Page() {
  return <ComingSoon title="Billing" phase={2} items={["Plans and memberships synced with Stripe", "Online join and checkout", "Failed-payment follow-up", "Freezes, cancellations and refunds"]} />;
}
