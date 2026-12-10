"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard, Users, Target, CalendarDays, CreditCard, MessageSquare, Megaphone, ShoppingBag,
  IdCard, BarChart3, Settings, Menu, X, Search, LogOut, Smartphone, Dumbbell, ScanLine, ListChecks, LifeBuoy, Lock, Building2, ArrowLeftRight } from "lucide-react";
import { switchGym } from "@/lib/account-actions";
import { cn } from "@/lib/utils";
import { Logo } from "./theme";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Role } from "@/lib/types";
import { ROLE_LABEL } from "@/lib/types";
import { Breadcrumbs, CrumbProvider } from "./breadcrumbs";

const NAV: { href: string; label: string; icon: typeof Users; roles: Role[] }[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/tasks", label: "My tasks", icon: ListChecks, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/people", label: "People", icon: Users, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/leads", label: "Leads", icon: Target, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/schedule", label: "Schedule", icon: CalendarDays, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/workouts", label: "Workouts", icon: Dumbbell, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/billing", label: "Billing", icon: CreditCard, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/messages", label: "Messages", icon: MessageSquare, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/marketing", label: "Marketing", icon: Megaphone, roles: ["owner", "manager"] },
  { href: "/admin/store", label: "Store", icon: ShoppingBag, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/staff", label: "Staff", icon: IdCard, roles: ["owner", "manager"] },
  { href: "/admin/reports", label: "Reports", icon: BarChart3, roles: ["owner", "manager", "front_desk"] },
  { href: "/admin/settings", label: "Settings", icon: Settings, roles: ["owner", "manager"] },
  { href: "/admin/help", label: "Help", icon: LifeBuoy, roles: ["owner", "manager", "front_desk"] },
];

type Props = {
  gymName: string; logo?: string | null; role: Role; userName: string; children: React.ReactNode;
  /** nav sections the gym's plan doesn't include (still open: they show an upgrade card) */
  locked?: string[];
  platformAdmin?: boolean;
  gyms?: { id: string; name: string }[];
  gymId?: string;
  /** trial / support / payment banners, shown above every page */
  banner?: React.ReactNode;
};

export function AdminShell({ gymName, logo, role, userName, children, locked = [], platformAdmin, gyms = [], gymId, banner }: Props) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const items = NAV.filter((n) => n.roles.includes(role));
  const isActive = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));

  const nav = (
    <nav className="flex flex-col gap-0.5 px-3">
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3 h-10 text-[14px] font-medium text-white/65 hover:text-white hover:bg-white/5 transition",
            isActive(href) && "bg-white/10 text-white",
          )}
        >
          <Icon size={18} className={cn(isActive(href) && "text-brand")} />
          {label}
          {locked.includes(href) && <Lock size={13} className="ml-auto text-white/40" aria-label="Not in your plan" />}
        </Link>
      ))}
      <div className="my-3 border-t border-white/10" />
      <Link href="/coach" className="flex items-center gap-3 rounded-xl px-3 h-10 text-[14px] font-medium text-white/65 hover:text-white hover:bg-white/5">
        <Dumbbell size={18} /> Coach view
      </Link>
      <Link href="/app" className="flex items-center gap-3 rounded-xl px-3 h-10 text-[14px] font-medium text-white/65 hover:text-white hover:bg-white/5">
        <Smartphone size={18} /> Member app
      </Link>
      {platformAdmin && (
        <Link href="/platform" className="flex items-center gap-3 rounded-xl px-3 h-10 text-[14px] font-medium text-white/65 hover:text-white hover:bg-white/5" data-testid="nav-platform">
          <Building2 size={18} /> Owner console
        </Link>
      )}
      {role !== "coach" && (
        <Link href="/kiosk" className="flex items-center gap-3 rounded-xl px-3 h-10 text-[14px] font-medium text-white/65 hover:text-white hover:bg-white/5">
          <ScanLine size={18} /> Check-in kiosk
        </Link>
      )}
    </nav>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 flex-col bg-[#111114] py-5">
        <div className="flex items-center gap-3 px-6 mb-6">
          <Logo name={gymName} logo={logo} size={34} />
          <span className="font-bold text-white truncate">{gymName}</span>
        </div>
        {gyms.length > 1 && <GymSwitcher gyms={gyms} gymId={gymId} />}
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <UserBox name={userName} role={role} />
      </aside>

      {/* mobile drawer */}
      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-72 bg-[#111114] py-5 flex flex-col pt-safe">
            <div className="flex items-center justify-between px-6 mb-6">
              <div className="flex items-center gap-3">
                <Logo name={gymName} logo={logo} size={32} />
                <span className="font-bold text-white truncate">{gymName}</span>
              </div>
              <button onClick={() => setOpen(false)} className="text-white/70 p-2 -mr-2" aria-label="Close menu"><X size={20} /></button>
            </div>
            {gyms.length > 1 && <GymSwitcher gyms={gyms} gymId={gymId} />}
            <div className="flex-1 overflow-y-auto">{nav}</div>
            <UserBox name={userName} role={role} />
          </div>
          <button className="flex-1 bg-black/40" onClick={() => setOpen(false)} aria-label="Close menu" />
        </div>
      )}

      <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur border-b border-line pt-safe">
        <div className="flex items-center gap-3 px-4 lg:px-8 h-16">
          <button className="lg:hidden p-2 -ml-2" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <GlobalSearch />
        </div>
      </header>
      <main className="px-4 lg:px-8 py-5 lg:py-7 max-w-[1400px]"><CrumbProvider>{banner}<Breadcrumbs className="mb-3" />{children}</CrumbProvider></main>
    </div>
  );
}

function UserBox({ name, role }: { name: string; role: Role }) {
  const router = useRouter();
  return (
    <div className="mx-3 mt-3 rounded-xl bg-white/5 p-3 flex items-center justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white truncate">{name}</p>
        <p className="text-xs text-white/50">{ROLE_LABEL[role]}</p>
      </div>
      <button
        title="Sign out"
        aria-label="Sign out"
        className="text-white/60 hover:text-white p-2"
        onClick={async () => {
          await supabaseBrowser().auth.signOut();
          router.replace("/login");
        }}
      >
        <LogOut size={18} />
      </button>
    </div>
  );
}

type Hit = { id: string; first_name: string; last_name: string; email: string | null; phone: string | null; status: string };

function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setHits([]);
    const t = setTimeout(async () => {
      const s = term.replace(/[%,()]/g, " ");
      const digits = s.replace(/\D/g, "");
      const ors = [`first_name.ilike.%${s}%`, `last_name.ilike.%${s}%`, `email.ilike.%${s}%`];
      if (digits.length >= 3) ors.push(`phone.ilike.%${digits.slice(-4)}%`);
      const parts = s.split(/\s+/);
      let query = supabaseBrowser().from("people").select("id, first_name, last_name, email, phone, status").is("archived_at", null).limit(8);
      query = parts.length > 1 ? query.ilike("first_name", `${parts[0]}%`).ilike("last_name", `${parts[1]}%`) : query.or(ors.join(","));
      const { data } = await query;
      setHits((data as Hit[]) ?? []);
      setIdx(0);
    }, 150);
    return () => clearTimeout(t);
  }, [q]);

  const go = (id: string) => {
    setOpen(false);
    setQ("");
    router.push(`/admin/people/${id}`);
  };

  return (
    <div className="relative flex-1 max-w-xl">
      <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
          if (e.key === "Enter" && hits[idx]) go(hits[idx].id);
          if (e.key === "Escape") ref.current?.blur();
        }}
        placeholder="Search name, email or phone"
        aria-label="Search people"
        className="w-full h-11 rounded-xl bg-surface border border-line pl-10 pr-14 text-base focus:outline-none focus:ring-4 ring-brand focus:border-brand"
      />
      <kbd className="hidden md:block absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted border border-line rounded px-1.5 py-0.5">Ctrl K</kbd>
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 mt-2 rounded-xl border border-line bg-surface shadow-[var(--shadow-float)] overflow-hidden">
          {hits.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">No one matches &ldquo;{q}&rdquo;</p>
          ) : (
            hits.map((h, i) => (
              <button
                key={h.id}
                onMouseDown={() => go(h.id)}
                className={cn("w-full text-left px-4 py-2.5 flex items-center justify-between gap-3", i === idx && "bg-bg")}
              >
                <span>
                  <span className="font-medium">{h.first_name} {h.last_name}</span>
                  <span className="block text-xs text-muted">{[h.email, h.phone].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="text-xs text-muted capitalize">{h.status.replace("_", " ")}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function GymSwitcher({ gyms, gymId }: { gyms: { id: string; name: string }[]; gymId?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="mx-6 -mt-3 mb-5 flex items-center gap-2 text-xs text-white/60">
      <ArrowLeftRight size={14} className="shrink-0" />
      <span className="sr-only">Switch gym</span>
      <select aria-label="Switch gym" disabled={busy} value={gymId} onChange={async (e) => { setBusy(true); await switchGym(e.target.value); }}
        className="flex-1 min-w-0 h-8 rounded-lg bg-white/10 text-white px-2 text-xs border-0">
        {gyms.map((g) => <option key={g.id} value={g.id} className="text-ink">{g.name}</option>)}
      </select>
    </label>
  );
}
