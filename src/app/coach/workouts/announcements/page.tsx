import { requireContext, STAFF } from "@/lib/context";
import { AnnouncementsPage } from "@/components/announcements/announcements-page";

export const metadata = { title: "Announcements" };

export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <h1 className="text-xl font-bold mb-3">Announcements</h1>
      <AnnouncementsPage ctx={ctx} base="/coach/workouts/announcements" sp={await searchParams} />
    </>
  );
}
