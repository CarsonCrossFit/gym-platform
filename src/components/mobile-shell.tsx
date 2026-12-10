"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Logo } from "./theme";
import { Breadcrumbs, CrumbProvider } from "./breadcrumbs";
import { Home, CalendarDays, User, Users, Dumbbell, LayoutDashboard, ScanLine, MessageCircle, Clock, ClipboardList, ShoppingBag } from "lucide-react";

const ICONS = { home: Home, calendar: CalendarDays, user: User, users: Users, lift: Dumbbell, admin: LayoutDashboard, scan: ScanLine, chat: MessageCircle, clock: Clock, board: ClipboardList, store: ShoppingBag };
export type Tab = { href: string; label: string; icon: keyof typeof ICONS; external?: boolean };

export function MobileShell({ gymName, logo, tabs, children, right }: { gymName: string; logo?: string | null; tabs: Tab[]; children: React.ReactNode; right?: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 bg-surface/90 backdrop-blur border-b border-line pt-safe">
        <div className="max-w-xl mx-auto flex items-center gap-3 pl-4 pr-2 h-14">
          <Logo name={gymName} logo={logo} size={30} />
          <span className="font-semibold truncate">{gymName}</span>
          <div className="ml-auto">{right}</div>
        </div>
      </header>
      <main className="max-w-xl mx-auto px-4 pt-4 pb-28"><CrumbProvider><Breadcrumbs hideOn={tabs.map((t) => t.href)} className="mb-3" />{children}</CrumbProvider></main>
      <nav className="fixed bottom-0 inset-x-0 z-20 bg-surface/95 backdrop-blur border-t border-line pb-safe">
        <div className="max-w-xl mx-auto grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
          {tabs.map((t) => {
            const Icon = ICONS[t.icon];
            const active = !t.external && (t.href === path || (t.href !== tabs[0].href && path.startsWith(t.href)));
            const cls = cn("flex flex-col items-center justify-center gap-1 h-16 text-xs font-medium", active ? "text-brand-strong" : "text-muted");
            return t.external ? (
              <a key={t.href} href={t.href} target="_blank" rel="noreferrer" className={cls}><Icon size={22} aria-hidden />{t.label}</a>
            ) : (
              <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={cls}><Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden />{t.label}</Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
