import { requireContext } from "@/lib/context";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "next/link";

export async function generateMetadata() {
  return { title: "Member app", manifest: "/manifest.webmanifest" };
}

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const lift = ctx.settings.contact.lift_check_url;
  const tabs: Tab[] = [
    { href: "/app", label: "Home", icon: "home" },
    { href: "/app/schedule", label: "Schedule", icon: "calendar" },
    ...(lift ? [{ href: lift, label: "Lift Check", icon: "lift" as const, external: true }] : []),
    { href: "/app/messages", label: "Messages", icon: "chat" },
    { href: "/app/account", label: "Account", icon: "user" },
  ];
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <MobileShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} tabs={tabs}
        right={ctx.role !== "member" ? <Link href={ctx.role === "coach" ? "/coach" : "/admin"} className="text-sm font-medium text-muted">Staff view</Link> : undefined}>
        {children}
      </MobileShell>
    </>
  );
}
