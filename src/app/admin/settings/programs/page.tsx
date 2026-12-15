import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { ProgramsForm } from "./programs-form";
import { LevelsEditor } from "./levels-editor";
import { gymLevels } from "@/lib/workouts";
export const metadata = { title: "Workout levels & hours" };
export default async function Page() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("level_usage", { p_gym: ctx.gymId });
  const usage = Object.fromEntries(((data ?? []) as { level: string; scores: number; workouts: number }[])
    .map((u) => [u.level, { scores: Number(u.scores), workouts: Number(u.workouts) }]));
  return (
    <div className="space-y-6">
      <LevelsEditor levels={gymLevels(ctx.settings.rules)} usage={usage} />
      <ProgramsForm hours={ctx.settings.hours} />
    </div>
  );
}
