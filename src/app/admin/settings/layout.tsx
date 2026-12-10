import { requireContext, ADMIN } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { SettingsNav } from "./nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(ADMIN);
  return (
    <>
      <PageHeader title="Settings" subtitle="Everything gym-specific lives here, so a rebrand or rule change is one edit." />
      <div className="grid lg:grid-cols-[220px_1fr] gap-4 lg:gap-8">
        <SettingsNav isOwner={ctx.role === "owner"} />
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
