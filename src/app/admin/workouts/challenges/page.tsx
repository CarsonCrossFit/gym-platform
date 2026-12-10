import { requireContext, STAFF } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { ChallengesPage } from "@/components/challenges/challenges-page";

export const metadata = { title: "Challenges" };

export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string; view?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <PageHeader title="Challenges" subtitle="Gym challenges with points for classes, scores and PRs. Standings show in the member app and on the TV." />
      <ChallengesPage ctx={ctx} base="/admin/workouts/challenges" sp={await searchParams} />
    </>
  );
}
