import { requireContext, STAFF } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { WorkoutWeek } from "@/components/workouts/pages";

export const metadata = { title: "Workouts" };

export default async function Page({ searchParams }: { searchParams: Promise<{ program?: string; week?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <PageHeader title="Workouts" subtitle="Post each day's workout. Members see it the night before, log scores, and get their PRs celebrated." />
      <WorkoutWeek ctx={ctx} base="/admin/workouts" sp={await searchParams} />
    </>
  );
}
