"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/platform", label: "Overview" },
  { href: "/platform/gyms", label: "Gyms" },
  { href: "/platform/plans", label: "Plans" },
  { href: "/platform/settings", label: "Settings" },
  { href: "/platform/audit", label: "Activity log" },
];

export function PlatformTabs() {
  const path = usePathname();
  return (
    <nav className="max-w-[1300px] mx-auto px-4 lg:px-8 flex gap-1 overflow-x-auto">
      {TABS.map((t) => {
        const on = t.href === "/platform" ? path === t.href : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={cn("px-3 h-10 flex items-center text-sm font-medium border-b-2 whitespace-nowrap", on ? "border-[var(--brand)] text-white" : "border-transparent text-white/60 hover:text-white")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
