import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Reports" };
export default function Page() {
  return <ComingSoon title="Reports" phase={6} items={["Revenue, churn and retention reports", "Attendance heat map", "Lead funnel and conversion", "Coach-safe dashboard without dollar amounts"]} />;
}
