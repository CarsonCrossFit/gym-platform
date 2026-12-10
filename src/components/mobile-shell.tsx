"use client";
import Link from "next/link";
import { useState } from "react";
import { PageSkeleton } from "./ui";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Logo } from "./theme";
import { Breadcrumbs, CrumbProvider } from "./breadcrumbs";
import { Home, CalendarDays, User, Users, Dumbbell, LayoutDashboard, ScanLine, MessageCircle, Clock, ClipboardList, ShoppingBag, Trophy } from "lucide-react";

const ICONS = { home: Home, calendar: CalendarDays, user: User, users: Users, lift: Dumbbell, admin: LayoutDashboard, scan: ScanLine, chat: MessageCircle, clock: Clock, board: ClipboardList, store: ShoppingBag, trophy: Trophy };
export type Tab = { href: string; label: string; icon: keyof typeof ICONS; external?: boolean };

export function MobileShell({ gymName, logo, tabs, children, right }: { gymName: string; logo?: string | null; tabs: Tab[]; children: React.ReactNode; right?: React.ReactNode }) {
  const path = usePathname();
  // a tab tap shows the loading outline straight away, even on a slow connection; it clears when the new screen arrives
  const [going, setGoing] = useState<{ from: string; to: string } | null>(null);
  const loading = !!going && going.from === path;
  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 bg-surface/90 backdrop-blur border-b border-line pt-safe">
        <div className="max-w-xl mx-auto flex items-center gap-3 pl-4 pr-2 min-h-14">
          <Logo name={gymName} logo={logo} size={30} />
          <span className="min-w-0 flex-1 font-semibold truncate">{gymName}</span>
          <div className="ml-auto shrink-0">{right}</div>
        </div>
      </header>
      <main className="max-w-xl mx-auto px-4 pt-3 pb-[calc(var(--bottom-bar)+1rem)]"><CrumbProvider>{loading ? <PageSkeleton tiles={2} rows={4} /> : <><Breadcrumbs hideOn={tabs.map((t) => t.href)} className="mb-3" />{children}</>}</CrumbProvider></main>
      <nav data-tabbar className="fixed bottom-0 inset-x-0 z-20 bg-surface/95 backdrop-blur border-t border-line pb-safe">
        <div className="max-w-xl mx-auto grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            const Icon = ICONS[t.icon];
            const active = !t.external && (t.href === path || (t.href !== tabs[0].href && path.startsWith(t.href)));
            const cls = cn("flex min-w-0 flex-col items-center justify-center gap-1 h-16 px-0.5 text-[clamp(10px,0.75rem,13px)] font-medium", active ? "text-brand-strong" : "text-muted");
            return t.external ? (
              <a key={t.href} href={t.href} target="_blank" rel="noreferrer" className={cls}><Icon size={22} aria-hidden /><span className="max-w-full truncate">{t.label}</span></a>
            ) : (
              <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={cls}
                onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && t.href !== path) setGoing({ from: path, to: t.href }); }}><Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden /><span className="max-w-full truncate">{t.label}</span></Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
