import { requireContext, STAFF } from "@/lib/context";
import { ChallengesPage } from "@/components/challenges/challenges-page";

export const metadata = { title: "Challenges" };

export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string; view?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <h1 className="text-xl font-bold mb-3">Challenges</h1>
      <ChallengesPage ctx={ctx} base="/coach/workouts/challenges" sp={await searchParams} />
    </>
  );
}
