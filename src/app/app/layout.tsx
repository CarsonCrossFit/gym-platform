import { requireContext } from "@/lib/context";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "next/link";
import { MessageCircle } from "lucide-react";

export async function generateMetadata() {
  return { title: "Member app", manifest: "/manifest.webmanifest" };
}

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const tabs: Tab[] = [
    { href: "/app", label: "Home", icon: "home" },
    { href: "/app/schedule", label: "Schedule", icon: "calendar" },
    { href: "/app/workout", label: "Workout", icon: "lift" },
    { href: "/app/store", label: "Store", icon: "store" },
    { href: "/app/account", label: "Me", icon: "user" },
  ];
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <MobileShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} tabs={tabs}
        right={<div className="flex items-center gap-1">
          {ctx.role !== "member" && <Link href={ctx.role === "coach" ? "/coach" : "/admin"} className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Staff view</Link>}
          <Link href="/app/messages" aria-label="Messages" className="grid h-11 w-11 place-items-center rounded-lg text-ink hover:bg-black/5"><MessageCircle size={22} aria-hidden /></Link>
        </div>}>
        {children}
      </MobileShell>
    </>
  );
}
