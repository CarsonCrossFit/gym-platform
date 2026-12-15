import Link from "@/components/link";
import { requireContext, STAFF } from "@/lib/context";
import { guideFor } from "@/lib/help-guides";
import { GuideView } from "@/components/guide";
import { ShieldCheck, ChevronRight } from "lucide-react";

export const metadata = { title: "Help" };

export default async function CoachHelpPage() {
  const ctx = await requireContext(STAFF);
  return (
    <div className="space-y-4">
      <GuideView g={guideFor("coach")!} gymName={ctx.gymName} />
      <Link href="/account/security" className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4">
        <ShieldCheck size={20} className="text-brand-strong" aria-hidden />
        <span className="flex-1"><span className="block font-semibold">Two-step sign-in</span><span className="block text-sm text-muted">Add a code from your phone after your password</span></span>
        <ChevronRight size={18} className="text-muted" aria-hidden />
      </Link>
    </div>
  );
}
