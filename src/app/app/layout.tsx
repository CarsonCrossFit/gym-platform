import { requireContext } from "@/lib/context";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "next/link";

export async function generateMetadata() {
  return { title: "Member app", manifest: "/manifest.webmanifest" };
}

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const tabs: Tab[] = [
    { href: "/app", label: "Home", icon: "home" },
    { href: "/app/schedule", label: "Schedule", icon: "calendar" },
    { href: "/app/workout", label: "Workout", icon: "lift" },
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
