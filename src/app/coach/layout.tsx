import { requireContext, STAFF } from "@/lib/context";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "next/link";

export const metadata = { title: "Coach" };

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(STAFF);
  const lift = ctx.settings.contact.lift_check_url;
  const tabs: Tab[] = [
    { href: "/coach", label: "Today", icon: "calendar" },
    { href: "/coach/workouts", label: "Workouts", icon: "board" },
    { href: "/coach/members", label: "Members", icon: "users" },
    { href: "/coach/hours", label: "My hours", icon: "clock" },
    ...(lift ? [{ href: lift, label: "Lift Check", icon: "lift" as const, external: true }] : []),
  ];
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <MobileShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} tabs={tabs}
        right={<span className="flex items-center gap-1"><Link href="/coach/help" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Help</Link>{ctx.role !== "coach" && <Link href="/admin" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Admin</Link>}</span>}>
        {children}
      </MobileShell>
    </>
  );
}
