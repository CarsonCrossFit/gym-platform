import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "checklist", label: "Checklist", href: "/admin/settings/go-live" },
  { key: "payments", label: "Moving payments", href: "/admin/settings/go-live/payments" },
  { key: "launch", label: "Launch kit", href: "/admin/settings/go-live/launch-kit" },
];

export function GoLiveTabs({ active }: { active: "checklist" | "payments" | "launch" }) {
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-xl bg-zinc-100 p-1 w-fit max-w-full" aria-label="Go-live sections">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}
          className={cn("whitespace-nowrap rounded-lg px-3 h-9 inline-flex items-center text-sm font-medium", active === t.key ? "bg-white shadow-sm text-ink" : "text-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
