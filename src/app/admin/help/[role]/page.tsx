import { notFound } from "next/navigation";
import { requireContext, DESK } from "@/lib/context";
import { guideFor } from "@/lib/help-guides";
import { GuideView } from "@/components/guide";
import { SetCrumb } from "@/components/breadcrumbs";

export const metadata = { title: "Staff guide" };

export default async function GuidePage({ params }: { params: Promise<{ role: string }> }) {
  const ctx = await requireContext(DESK);
  const { role } = await params;
  const g = guideFor(role);
  if (!g) notFound();
  return (
    <>
      <SetCrumb id={role} label={g.title} />
      <GuideView g={g} gymName={ctx.gymName} />
    </>
  );
}
