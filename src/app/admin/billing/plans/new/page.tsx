import Link from "next/link";
import { requireContext, ADMIN } from "@/lib/context";
import { PlanForm } from "../plan-form";

export const metadata = { title: "New plan" };

export default async function NewPlan() {
  const ctx = await requireContext(ADMIN);
  return (
    <div className="space-y-4">
      <Link href="/admin/billing/plans" className="text-sm text-muted hover:text-ink">← All plans</Link>
      <h2 className="text-lg font-bold">New plan</h2>
      <PlanForm programs={ctx.settings.programs} />
    </div>
  );
}
