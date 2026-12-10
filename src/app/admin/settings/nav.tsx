"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function SettingsNav({ isOwner }: { isOwner: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/admin/settings/go-live", label: "Go-live" },
    { href: "/admin/settings", label: "Gym & branding" },
    { href: "/admin/settings/rules", label: "Booking & billing rules" },
    { href: "/admin/settings/programs", label: "Programs & hours" },
    { href: "/admin/settings/waivers", label: "Waiver" },
    { href: "/admin/settings/import", label: "Import from Kilo" },
    { href: "/admin/settings/connections", label: "Connections" },
    { href: "/admin/settings/xero", label: "Xero" },
    { href: "/admin/settings/website", label: "Website & widgets" },
    { href: "/admin/settings/status", label: "Status" },
    ...(isOwner ? [{ href: "/admin/settings/plan", label: "Plan & billing" }, { href: "/admin/settings/data", label: "Your data" }, { href: "/admin/settings/sample-data", label: "Sample data" }, { href: "/admin/settings/audit", label: "Audit log" }] : []),
  ];
  return (
    <nav className="flex lg:flex-col gap-1 overflow-x-auto -mx-1 px-1 lg:mx-0 lg:px-0">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={cn("whitespace-nowrap rounded-xl px-3 h-10 flex items-center text-sm font-medium text-muted hover:text-ink hover:bg-surface", (path === i.href || (i.href === "/admin/settings/go-live" && path.startsWith(i.href))) && "bg-surface text-ink shadow-sm border border-line")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
