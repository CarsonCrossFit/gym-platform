import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { PlanForm } from "../plan-form";

export const metadata = { title: "New plan" };

export default async function NewPlan() {
  const ctx = await requireContext(ADMIN);
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">New plan</h2>
      <PlanForm programs={ctx.settings.programs} />
    </div>
  );
}
