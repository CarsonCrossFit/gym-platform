"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { settingsFor } from "@/lib/nav";

export function SettingsNav({ isOwner }: { isOwner: boolean }) {
  const path = usePathname();
  const [q, setQ] = useState("");
  const groups = settingsFor(isOwner);
  const term = q.trim().toLowerCase();
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => !term || `${i.label} ${i.words ?? ""}`.toLowerCase().includes(term)) })).filter((g) => g.items.length);
  const active = (href: string) => path === href || (href !== "/admin/settings" && path.startsWith(href + "/"));
  const all = groups.flatMap((g) => g.items);
  const current = all.find((i) => active(i.href)) ?? all[0];
  return (
    <>
      {/* phones: one dropdown instead of a long sideways strip */}
      <label className="lg:hidden block">
        <span className="sr-only">Settings section</span>
        <select className="w-full h-11 rounded-lg border border-line-strong bg-surface px-3 text-base" value={current.href}
          onChange={(e) => { window.location.href = e.target.value; }}>
          {groups.map((g) => <optgroup key={g.title} label={g.title}>{g.items.map((i) => <option key={i.href} value={i.href}>{i.label}</option>)}</optgroup>)}
        </select>
      </label>
      <nav aria-label="Settings" className="hidden lg:block space-y-5">
        <label className="relative block">
          <span className="sr-only">Search settings</span>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" className="w-full h-10 rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-sm" />
        </label>
        {shown.map((g) => (
          <div key={g.title}>
            <p className="px-3 mb-1 text-xs font-medium text-muted">{g.title}</p>
            {g.items.map((i) => (
              <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
                className={cn("flex items-center rounded-lg px-3 h-9 text-sm text-muted hover:text-ink hover:bg-black/5", active(i.href) && "bg-brand-soft text-brand-strong font-medium hover:bg-brand-soft")}>
                {i.label}
              </Link>
            ))}
          </div>
        ))}
        {!shown.length && <p className="px-3 text-sm text-muted">No settings match.</p>}
      </nav>
    </>
  );
}
