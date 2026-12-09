import { requireContext, STAFF } from "@/lib/context";
import { guideFor } from "@/lib/help-guides";
import { GuideView } from "@/components/guide";

export const metadata = { title: "Help" };

export default async function CoachHelpPage() {
  const ctx = await requireContext(STAFF);
  return <GuideView g={guideFor("coach")!} gymName={ctx.gymName} />;
}
