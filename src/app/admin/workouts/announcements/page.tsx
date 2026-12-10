import { requireContext, STAFF } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { AnnouncementsPage } from "@/components/announcements/announcements-page";

export const metadata = { title: "Announcements" };

export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const ctx = await requireContext(STAFF);
  return (
    <>
      <PageHeader title="Announcements" subtitle="Holiday hours, events, challenges: shown on the gym TV and in the member app." />
      <AnnouncementsPage ctx={ctx} base="/admin/workouts/announcements" sp={await searchParams} />
    </>
  );
}
