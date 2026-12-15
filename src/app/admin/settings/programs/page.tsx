import { requireContext, ADMIN } from "@/lib/context";
import { ProgramsForm } from "./programs-form";
import { levelNames } from "@/lib/workouts";
export const metadata = { title: "Workout levels & hours" };
export default async function Page() {
  const ctx = await requireContext(ADMIN);
  return <ProgramsForm hours={ctx.settings.hours} levels={levelNames(ctx.settings.rules)} />;
}
