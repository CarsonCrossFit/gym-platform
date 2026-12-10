import { PlanGate } from "@/components/plan-gate";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <PlanGate feature="marketing">{children}</PlanGate>;
}
