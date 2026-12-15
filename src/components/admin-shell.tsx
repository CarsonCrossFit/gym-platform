"use client";
import Link from "@/components/link";
import { usePathname, useRouter } from "next/navigation";
import { useBackToClose, leaveOnLinkClick, leaveSheetTo } from "@/lib/use-back-close";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  House, Users, Target, CalendarDays, CreditCard, MessageSquare, Megaphone, ShoppingBag, IdCard, BarChart3, Settings,
  Menu, X, Search, LogOut, Smartphone, Dumbbell, ScanLine, LifeBuoy, Lock, Building2, ArrowLeftRight, Plus, Bell,
  PanelLeftClose, PanelLeftOpen, UserPlus, CalendarPlus, Receipt, PenSquare, ListChecks, CornerDownLeft, FileText, ShieldCheck, ClipboardList } from "lucide-react";
import { switchGym } from "@/lib/account-actions";
import { cn } from "@/lib/utils";
import { Logo } from "./theme";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Role } from "@/lib/types";
import { ROLE_LABEL } from "@/lib/types";
import { NAV_MAIN, NAV_MORE, settingsFor, type NavKey } from "@/lib/nav";
import { Breadcrumbs, CrumbProvider } from "./breadcrumbs";
import { statusLabel } from "./ui";

const ICON: Record<NavKey, typeof Users> = {
  today: House, people: Users, leads: Target, schedule: CalendarDays, workouts: Dumbbell, messages: MessageSquare,
  billing: CreditCard, reports: BarChart3, marketing: Megaphone, store: ShoppingBag, staff: IdCard, settings: Settings,
};

/** The "+ New" menu: the five things the front desk adds most. */
const NEW_ITEMS = [
  { label: "Member", href: "/admin/people/new", icon: UserPlus },
  { label: "Lead", href: "/admin/leads?new=1", icon: Target },
  { label: "Sale", href: "/admin/store?tab=sell", icon: Receipt },
  { label: "Class", href: "/admin/schedule?new=1", icon: CalendarPlus },
  { label: "Message", href: "/admin/messages?new=1", icon: PenSquare },
];

export type Alerts = { tasks: number; unread: number; failed: number };

type Props = {
  gymName: string; logo?: string | null; role: Role; userName: string; children: React.ReactNode;
  /** nav sections the gym's plan doesn't include (still open: they show an upgrade card) */
  locked?: string[];
  platformAdmin?: boolean;
  gyms?: { id: string; name: string }[];
  gymId?: string;
  /** trial / support / payment banners, shown above every page */
  banner?: React.ReactNode;
  alerts?: Alerts;
};

/* sidebar collapsed to icons, remembered on this computer */
const KEY = "gymos-nav-collapsed";
const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); window.addEventListener(KEY, cb); return () => { window.removeEventListener("storage", cb); window.removeEventListener(KEY, cb); }; };
function useCollapsed(): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "1", () => false);
  return [v, (on) => { localStorage.setItem(KEY, on ? "1" : "0"); window.dispatchEvent(new Event(KEY)); }];
}
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function AdminShell({ gymName, logo, role, userName, children, locked = [], platformAdmin, gyms = [], gymId, banner, alerts }: Props) {
  const path = usePathname();
  const router = useRouter();
  const [drawerAt, setDrawerAt] = useState<string | null>(null);
  const drawer = drawerAt === path; // closes by itself when the page changes
  useBackToClose(drawer, () => setDrawerAt(null));
  const [collapsed, setCollapsed] = useCollapsed();
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState<null | "new" | "alerts" | "me">(null);
  const main = NAV_MAIN.filter((n) => n.roles.includes(role));
  const more = NAV_MORE.filter((n) => n.roles.includes(role));
  const isActive = (href: string) => (href === "/admin" ? path === "/admin" || path.startsWith("/admin/tasks") : path.startsWith(href));
  const alertCount = alerts ? alerts.tasks + alerts.unread + alerts.failed : 0;

  // keyboard: Ctrl/Cmd K or / to search, N for new, Esc to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      if (e.key === "Escape") { setMenu(null); return; }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); setPalette(true); }
      if (e.key.toLowerCase() === "n") { e.preventDefault(); setMenu("new"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const item = (href: string, label: string, Icon: typeof Users, opts: { testId?: string; lock?: boolean; small?: boolean } = {}) => (
    <Link
      key={href}
      href={href}
      title={collapsed ? label : undefined}
      aria-current={isActive(href) ? "page" : undefined}
      data-testid={opts.testId}
      className={cn(
        "group flex items-center gap-3 rounded-lg px-3 h-11 lg:h-9 text-sm font-medium text-muted hover:text-ink hover:bg-black/5",
        collapsed && "lg:justify-center lg:px-0",
        isActive(href) && "bg-brand-soft text-brand-strong hover:bg-brand-soft hover:text-brand-strong",
      )}
    >
      <Icon size={20} className="shrink-0" aria-hidden />
      <span className={cn("truncate", collapsed && "lg:sr-only")}>{label}</span>
      {opts.lock && <Lock size={14} className={cn("ml-auto text-muted", collapsed && "lg:hidden")} aria-label="Not in your plan" />}
    </Link>
  );

  const nav = (
    <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
      {main.map((n) => item(n.href, n.label, ICON[n.key], { lock: locked.includes(n.href) }))}
      <div className="my-2 border-t border-line" />
      {more.map((n) => item(n.href, n.label, ICON[n.key], { lock: locked.includes(n.href) }))}
      <div className="my-2 border-t border-line" />
      <p className={cn("px-3 pt-1 pb-1 text-xs text-muted", collapsed && "lg:sr-only")}>Switch to</p>
      {item("/coach", "Coach view", Dumbbell)}
      {item("/app", "Member app", Smartphone)}
      {role !== "coach" && item("/kiosk", "Check-in kiosk", ScanLine)}
      {item("/class-kiosk", "Class kiosk", ClipboardList)}
      {platformAdmin && item("/platform", "Owner console", Building2, { testId: "nav-platform" })}
    </nav>
  );

  return (
    <div className={cn("min-h-dvh", collapsed ? "lg:pl-16" : "lg:pl-60")}>
      {/* desktop sidebar */}
      <aside className={cn("hidden lg:flex fixed inset-y-0 left-0 flex-col border-r border-line bg-subtle py-4", collapsed ? "w-16" : "w-60")}>
        <Link href="/admin" className={cn("flex items-center gap-3 px-5 mb-4 min-h-9", collapsed && "justify-center px-0")} title={gymName}>
          <Logo name={gymName} logo={logo} size={30} />
          <span className={cn("font-semibold truncate", collapsed && "sr-only")}>{gymName}</span>
        </Link>
        {gyms.length > 1 && !collapsed && <GymSwitcher gyms={gyms} gymId={gymId} />}
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="px-3 pt-2">
          <button type="button" onClick={() => setCollapsed(!collapsed)} title={collapsed ? "Expand menu" : "Collapse menu"}
            className={cn("flex w-full items-center gap-3 rounded-lg px-3 h-9 text-sm text-muted hover:text-ink hover:bg-black/5", collapsed && "justify-center px-0")}>
            {collapsed ? <PanelLeftOpen size={20} aria-hidden /> : <PanelLeftClose size={20} aria-hidden />}
            <span className={cn(collapsed && "sr-only")}>{collapsed ? "Expand menu" : "Collapse menu"}</span>
          </button>
        </div>
      </aside>

      {/* phone / tablet drawer */}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Menu" onClickCapture={leaveOnLinkClick(router)}>
          <div className="sheet-panel w-72 max-w-[85vw] bg-subtle border-r border-line py-4 flex flex-col pt-safe shadow-[var(--shadow-float)]">
            <div className="flex items-center justify-between px-5 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <Logo name={gymName} logo={logo} size={30} />
                <span className="font-semibold truncate">{gymName}</span>
              </div>
              <button type="button" onClick={() => setDrawerAt(null)} className="grid h-11 w-11 place-items-center -mr-3 rounded-lg text-muted" aria-label="Close menu"><X size={20} /></button>
            </div>
            {gyms.length > 1 && <GymSwitcher gyms={gyms} gymId={gymId} />}
            <div className="flex-1 overflow-y-auto">{nav}</div>
          </div>
          <button type="button" className="flex-1 bg-black/45" onClick={() => setDrawerAt(null)} aria-label="Close menu" />
        </div>
      )}

      <header className="sticky top-0 z-30 bg-bg/90 backdrop-blur border-b border-line pt-safe">
        <div className="flex items-center gap-2 px-3 sm:px-4 lg:px-8 min-h-14">
          <button type="button" className="lg:hidden grid size-[44px] shrink-0 place-items-center rounded-lg hover:bg-black/5" onClick={() => setDrawerAt(path)} aria-label="Open menu"><Menu size={22} /></button>
          <button type="button" onClick={() => setPalette(true)} aria-label="Search people, pages and actions" data-testid="open-search"
            className="flex min-w-0 flex-1 max-w-xl items-center gap-2 h-11 sm:h-10 rounded-lg border border-line-strong bg-surface px-3 text-left text-muted hover:border-zinc-400">
            <Search size={18} className="shrink-0" aria-hidden />
            <span className="truncate text-base sm:text-sm">Search<span className="hidden sm:inline"> people, pages and actions</span></span>
            <kbd className="ml-auto hidden md:inline rounded border border-line px-1.5 py-0.5 text-xs">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Link href="/app" aria-label="Switch to the member app" title="Member app" data-testid="to-member-app"
              className="grid size-[44px] sm:size-[40px] place-items-center rounded-lg hover:bg-black/5"><Smartphone size={20} aria-hidden /></Link>
            <Popover open={menu === "new"} onClose={() => setMenu(null)} label="New" align="right"
              trigger={<button type="button" onClick={() => setMenu(menu === "new" ? null : "new")} aria-haspopup="menu" aria-expanded={menu === "new"} data-testid="new-menu"
                className="inline-flex h-[44px] sm:h-[40px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-[12px] text-sm font-medium text-ink hover:bg-subtle"><Plus size={18} aria-hidden /><span className="hidden sm:inline">New</span><span className="sr-only sm:hidden">New</span></button>}>
              {NEW_ITEMS.map(({ label, href, icon: Icon }) => (
                <Link key={href} href={href} role="menuitem" onClick={() => setMenu(null)} className="flex items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle">
                  <Icon size={18} className="text-muted" aria-hidden />{label}
                </Link>
              ))}
              <p className="px-3 pt-1 pb-0.5 text-xs text-muted">Tip: press N anywhere</p>
            </Popover>
            <Popover open={menu === "alerts"} onClose={() => setMenu(null)} label="Notifications" align="right" wide
              trigger={<button type="button" onClick={() => setMenu(menu === "alerts" ? null : "alerts")} aria-label={alertCount ? `Notifications, ${alertCount} new` : "Notifications"} aria-expanded={menu === "alerts"}
                className="relative grid size-[44px] sm:size-[40px] place-items-center rounded-lg hover:bg-black/5"><Bell size={20} aria-hidden />
                {alertCount > 0 && <span className="absolute right-1.5 top-1.5 min-w-[16px] h-[16px] rounded-full bg-brand px-[4px] text-[11px] leading-[16px] font-medium text-brand-fg tabular-nums" aria-hidden>{alertCount > 99 ? "99+" : alertCount}</span>}
              </button>}>
              <AlertRow href="/admin/tasks" icon={ListChecks} n={alerts?.tasks ?? 0} one="task due today" many="tasks due today" onGo={() => setMenu(null)} />
              <AlertRow href="/admin/messages?f=unread" icon={MessageSquare} n={alerts?.unread ?? 0} one="unread conversation" many="unread conversations" onGo={() => setMenu(null)} />
              <AlertRow href="/admin/billing?view=failed" icon={CreditCard} n={alerts?.failed ?? 0} one="failed payment" many="failed payments" onGo={() => setMenu(null)} />
              {alertCount === 0 && <p className="px-3 py-2 text-sm text-muted">You&apos;re all caught up.</p>}
            </Popover>
            <Popover open={menu === "me"} onClose={() => setMenu(null)} label="Your account" align="right"
              trigger={<button type="button" onClick={() => setMenu(menu === "me" ? null : "me")} aria-label="Your account" aria-expanded={menu === "me"}
                className="grid size-[44px] sm:size-[40px] place-items-center rounded-lg hover:bg-black/5">
                <span className="grid size-[32px] place-items-center rounded-full bg-ink text-[12px] font-medium text-white">{userName.split(/\s+/).map((s) => s[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?"}</span>
              </button>}>
              <div className="px-3 py-2 border-b border-line mb-1">
                <p className="text-sm font-medium truncate">{userName}</p>
                <p className="text-xs text-muted">{ROLE_LABEL[role]}</p>
              </div>
              <Link href="/app" onClick={() => setMenu(null)} className="flex items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle"><Smartphone size={18} className="text-muted" aria-hidden />Member app</Link>
              <Link href="/coach" onClick={() => setMenu(null)} className="flex items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle"><Dumbbell size={18} className="text-muted" aria-hidden />Coach view</Link>
              <Link href="/admin/help" onClick={() => setMenu(null)} className="flex items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle"><LifeBuoy size={18} className="text-muted" aria-hidden />Help</Link>
              <Link href="/account/security" onClick={() => setMenu(null)} className="flex items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle"><ShieldCheck size={18} className="text-muted" aria-hidden />Two-step sign-in</Link>
              <SignOut />
            </Popover>
          </div>
        </div>
      </header>
      <main className="px-4 lg:px-8 py-5 lg:py-7 max-w-[1400px]"><CrumbProvider>{banner}<Breadcrumbs className="mb-3" />{children}</CrumbProvider></main>
      {palette && <CommandPalette role={role} onClose={() => setPalette(false)} go={(href) => { leaveSheetTo(router, href); setPalette(false); }} />}
    </div>
  );
}

function AlertRow({ href, icon: Icon, n, one, many, onGo }: { href: string; icon: typeof Users; n: number; one: string; many: string; onGo: () => void }) {
  if (!n) return null;
  return (
    <Link href={href} onClick={onGo} className="flex items-center gap-3 rounded-md px-3 h-11 text-sm hover:bg-subtle">
      <Icon size={18} className="text-muted" aria-hidden />
      <span><b className="font-semibold tabular-nums">{n}</b> {n === 1 ? one : many}</span>
    </Link>
  );
}

/** A small floating menu under a top-bar button. Closes on outside click or Esc. */
function Popover({ open, onClose, trigger, children, label, align = "left", wide }: { open: boolean; onClose: () => void; trigger: React.ReactNode; children: React.ReactNode; label: string; align?: "left" | "right"; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useBackToClose(open, onClose);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open, onClose]);
  return (
    <div ref={ref} className="relative">
      {trigger}
      {open && (
        <div role="menu" aria-label={label} onClickCapture={leaveOnLinkClick(router)} className={cn("pop absolute top-full mt-2 z-40 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-float)]", wide ? "w-72" : "w-56", align === "right" ? "right-0" : "left-0")}>
          {children}
        </div>
      )}
    </div>
  );
}

function SignOut() {
  const router = useRouter();
  return (
    <button type="button" className="flex w-full items-center gap-3 rounded-md px-3 h-11 sm:h-9 text-sm hover:bg-subtle"
      onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace("/login"); }}>
      <LogOut size={18} className="text-muted" aria-hidden />Sign out
    </button>
  );
}

type Hit = { id: string; first_name: string; last_name: string; email: string | null; phone: string | null; status: string };
type Row = { key: string; group: "People" | "Pages" | "Actions"; label: string; hint?: string; href: string; icon: typeof Users };

/** Ctrl/Cmd K: find any person, page or action. Arrow keys + Enter, Esc to close. */
function CommandPalette({ role, onClose, go }: { role: Role; onClose: () => void; go: (href: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useBackToClose(true, onClose);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [idx, setIdx] = useState(0);
  useEffect(() => { ref.current?.showModal(); }, []);

  useEffect(() => {
    const term = q.trim();
    const t = setTimeout(async () => {
      if (term.length < 2) { setHits([]); return; }
      const s = term.replace(/[%,()]/g, " ");
      const digits = s.replace(/\D/g, "");
      const ors = [`first_name.ilike.%${s}%`, `last_name.ilike.%${s}%`, `email.ilike.%${s}%`];
      if (digits.length >= 3) ors.push(`phone.ilike.%${digits.slice(-4)}%`);
      const parts = s.split(/\s+/);
      let query = supabaseBrowser().from("people").select("id, first_name, last_name, email, phone, status").is("archived_at", null).limit(6);
      query = parts.length > 1 ? query.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts[1]}%`) : query.or(ors.join(","));
      const { data } = await query;
      setHits((data as Hit[]) ?? []);
    }, 120);
    return () => clearTimeout(t);
  }, [q]);

  const term = q.trim().toLowerCase();
  const isOwner = role === "owner";
  const pages: Row[] = [
    ...[...NAV_MAIN, ...NAV_MORE].filter((n) => n.roles.includes(role)).map((n) => ({ key: n.href, group: "Pages" as const, label: n.label, hint: n.words, href: n.href, icon: ICON[n.key] })),
    { key: "/admin/tasks", group: "Pages", label: "My tasks", hint: "to do follow ups", href: "/admin/tasks", icon: ListChecks },
    { key: "/admin/help", group: "Pages", label: "Help", hint: "guide how to", href: "/admin/help", icon: LifeBuoy },
    ...(["owner", "manager"].includes(role) ? settingsFor(isOwner).flatMap((g) => g.items.map((i) => ({ key: i.href, group: "Pages" as const, label: `Settings: ${i.label}`, hint: i.words, href: i.href, icon: FileText }))) : []),
  ];
  const actions: Row[] = NEW_ITEMS.map((n) => ({ key: "new" + n.href, group: "Actions", label: `New ${n.label.toLowerCase()}`, hint: "add create sell", href: n.href, icon: n.icon }));
  const match = (r: Row) => !term || `${r.label} ${r.hint ?? ""}`.toLowerCase().includes(term);
  const people: Row[] = term.length >= 2 ? hits.map((h) => ({ key: h.id, group: "People", label: `${h.first_name} ${h.last_name}`, hint: [statusLabel(h.status), h.email, h.phone].filter(Boolean).join(" · "), href: `/admin/people/${h.id}`, icon: Users })) : [];
  const rows = [...people, ...actions.filter(match).slice(0, term ? 5 : 5), ...pages.filter(match).slice(0, term ? 8 : 6)];
  const at = Math.min(idx, Math.max(rows.length - 1, 0));

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label="Search"
      className="pop mx-auto mt-[10vh] w-[calc(100%-1.5rem)] max-w-xl rounded-xl border border-line bg-surface p-0 text-ink shadow-[var(--shadow-float)] max-sm:mt-3">
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Search size={18} className="text-muted shrink-0" aria-hidden />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} aria-label="Search people, pages and actions" data-testid="search-input"
          placeholder="Find a person, page or action" className="h-14 flex-1 bg-transparent text-base outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setIdx(Math.min(at + 1, rows.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setIdx(Math.max(at - 1, 0)); }
            if (e.key === "Enter" && rows[at]) { e.preventDefault(); go(rows[at].href); }
          }} />
        <button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center -mr-2 rounded-lg text-muted hover:bg-black/5" aria-label="Close"><X size={18} /></button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-2" role="listbox" aria-label="Results">
        {term.length >= 2 && !people.length && <p className="px-3 py-2 text-sm text-muted">No people match &ldquo;{q.trim()}&rdquo;.</p>}
        {(["People", "Actions", "Pages"] as const).map((g) => {
          const list = rows.filter((r) => r.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="mb-1">
              <p className="px-3 pt-2 pb-1 text-xs text-muted">{g}</p>
              {list.map((r) => {
                const i = rows.indexOf(r);
                const Icon = r.icon;
                return (
                  <button type="button" key={r.key} role="option" aria-selected={i === at} onMouseEnter={() => setIdx(i)} onClick={() => go(r.href)}
                    className={cn("flex w-full items-center gap-3 rounded-md px-3 min-h-11 text-left text-sm", i === at && "bg-subtle")}>
                    <Icon size={18} className="shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.label}</span>
                      {r.group === "People" && r.hint && <span className="block truncate text-xs text-muted">{r.hint}</span>}
                    </span>
                    {i === at && <CornerDownLeft size={14} className="text-muted" aria-hidden />}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="hidden sm:block border-t border-line px-4 py-2 text-xs text-muted">↑ ↓ to move · Enter to open · Esc to close · / or Ctrl K opens this anywhere</p>
    </dialog>
  );
}

function GymSwitcher({ gyms, gymId }: { gyms: { id: string; name: string }[]; gymId?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="mx-5 -mt-1 mb-4 flex items-center gap-2 text-xs text-muted">
      <ArrowLeftRight size={14} className="shrink-0" aria-hidden />
      <span className="sr-only">Switch gym</span>
      <select aria-label="Switch gym" disabled={busy} value={gymId} onChange={async (e) => { setBusy(true); await switchGym(e.target.value); }}
        className="flex-1 min-w-0 h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm">
        {gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </label>
  );
}
