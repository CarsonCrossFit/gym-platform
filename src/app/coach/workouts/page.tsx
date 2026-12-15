import { requireContext, STAFF } from "@/lib/context";
import { WorkoutWeek } from "@/components/workouts/pages";

export const metadata = { title: "Workouts" };
export const maxDuration = 300; // reading a programming PDF can take a minute or two

export default async function Page({ searchParams }: { searchParams: Promise<{ program?: string; week?: string; month?: string; view?: string; d?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <h1 className="text-xl font-bold mb-3">Workouts</h1>
      <WorkoutWeek ctx={ctx} base="/coach/workouts" sp={await searchParams} />
    </>
  );
}
