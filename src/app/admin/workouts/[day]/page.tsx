import { notFound } from "next/navigation";
import { requireContext, STAFF } from "@/lib/context";
import { WorkoutDay } from "@/components/workouts/pages";

export const metadata = { title: "Workout" };

export default async function Page({ params, searchParams }: { params: Promise<{ day: string }>; searchParams: Promise<{ program?: string; edit?: string }> }) {
  const ctx = await requireContext(STAFF);
  const { day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) notFound();
  return <WorkoutDay ctx={ctx} base="/admin/workouts" day={day} sp={await searchParams} />;
}
