import { requireContext, ADMIN } from "@/lib/context";
import { ProgramsForm } from "./programs-form";
export const metadata = { title: "Programs & hours" };
export default async function Page() {
  const ctx = await requireContext(ADMIN);
  return <ProgramsForm programs={ctx.settings.programs} hours={ctx.settings.hours} />;
}
