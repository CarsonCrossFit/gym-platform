import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { SampleButtons } from "./buttons";
import { Card } from "@/components/ui";
export const metadata = { title: "Sample data" };

export default async function Page() {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  const { count } = await supabase.from("people").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("is_sample", true);
  return (
    <Card className="p-6 max-w-2xl space-y-3">
      <h2 className="text-lg font-bold">Sample data</h2>
      <p className="text-sm text-muted">Sample people are clearly fake (example.com emails, names marked &ldquo;(sample)&rdquo; for coaches and leads) so you can try everything safely. Wipe them before you go live. Anything you imported or added yourself is never touched.</p>
      <p className="text-sm"><span className="font-semibold">{count ?? 0}</span> sample people right now.</p>
      <SampleButtons hasSample={(count ?? 0) > 0} />
    </Card>
  );
}
