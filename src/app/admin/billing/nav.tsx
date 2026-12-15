"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function BillingNav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/admin/billing", label: "Overview" },
    ...(isAdmin ? [{ href: "/admin/billing/plans", label: "Plans" }, { href: "/admin/billing/promos", label: "Promo codes" }] : []),
  ];
  return (
    <div className="flex gap-1 border-b border-line overflow-x-auto">
      {items.map((i) => {
        const on = i.href === "/admin/billing" ? path === i.href : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={cn("relative whitespace-nowrap px-3 py-2.5 text-sm font-medium text-muted hover:text-ink", on && "text-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand")}>
            {i.label}
          </Link>
        );
      })}
    </div>
  );
}
