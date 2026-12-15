"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { Search, X, Loader2 } from "lucide-react";

const STATUSES = [
  { v: "", l: "Members" }, { v: "active", l: "Active" }, { v: "trial", l: "Trial" }, { v: "past_due", l: "Past due" },
  { v: "frozen", l: "Frozen" }, { v: "cancelled,former", l: "Cancelled" }, { v: "lead", l: "Leads" },
];

export function PeopleFiltersBar({ plans, tags }: { plans: { id: string; name: string }[]; tags: string[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(sp.get("q") ?? "");

  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    n.delete("page");
    n.delete("n");
    start(() => router.replace(`${path}?${n}`, { scroll: false }));
  };

  useEffect(() => {
    const t = setTimeout(() => { if ((sp.get("q") ?? "") !== q) set("q", q || null); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const status = sp.get("status") ?? "";
  const risk = sp.get("risk") ?? "";
  const active = ["risk", "tag", "plan", "waiver", "archived", "q", "life"].some((k) => sp.get(k));
  const chip = "h-9 rounded-full px-3.5 text-sm font-medium border transition whitespace-nowrap";

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {STATUSES.map((s) => (
          <button key={s.l} onClick={() => set("status", s.v || null)} className={cn(chip, status === s.v ? "bg-ink text-white border-ink" : "bg-surface border-line hover:border-zinc-400")}>{s.l}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name, email, phone" className="w-full h-10 rounded-lg border border-line bg-surface pl-9 pr-3 text-sm focus:outline-none focus:ring-4 ring-brand focus:border-brand" />
        </div>
        <select aria-label="Lifecycle stage" value={sp.get("life") ?? ""} onChange={(e) => set("life", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm max-sm:flex-1">
          <option value="">Any stage</option>
          <option value="onboarding">Onboarding (first 30 days)</option>
          <option value="active">Active</option>
          <option value="at_risk">At risk</option>
          <option value="frozen">Frozen</option>
          <option value="cancelled">Cancelled</option>
          <option value="former">Former (win-back)</option>
        </select>
        <select aria-label="Risk" value={risk} onChange={(e) => set("risk", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm max-sm:flex-1">
          <option value="">Any risk</option>
          <option value="yellow,red">At risk (yellow or red)</option>
          <option value="red">Red only</option>
          <option value="yellow">Yellow only</option>
          <option value="green">On track</option>
        </select>
        <select aria-label="Plan" value={sp.get("plan") ?? ""} onChange={(e) => set("plan", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm sm:max-w-48 max-sm:flex-1">
          <option value="">Any plan</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label="Tag" value={sp.get("tag") ?? ""} onChange={(e) => set("tag", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm max-sm:flex-1">
          <option value="">Any tag</option>
          {tags.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Waiver" value={sp.get("waiver") ?? ""} onChange={(e) => set("waiver", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm max-sm:flex-1">
          <option value="">Any waiver</option>
          <option value="needs">Waiver missing or out of date</option>
        </select>
        <select aria-label="Sort" value={sp.get("sort") ?? ""} onChange={(e) => set("sort", e.target.value || null)} className="h-10 max-w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm max-sm:flex-1">
          <option value="">Sort: Name</option>
          <option value="last_visit">Sort: Longest since visit</option>
          <option value="joined">Sort: Newest members</option>
          <option value="created">Sort: Recently added</option>
        </select>
        <label className="inline-flex items-center gap-2 text-sm text-muted px-1">
          <input type="checkbox" checked={sp.get("archived") === "1"} onChange={(e) => set("archived", e.target.checked ? "1" : null)} /> Archived
        </label>
        {active && (
          <button onClick={() => { setQ(""); start(() => router.replace(`${path}${status ? `?status=${status}` : ""}`)); }} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink px-2">
            <X size={14} /> Clear
          </button>
        )}
        {pending && <Loader2 size={16} className="animate-spin text-muted" />}
      </div>
    </div>
  );
}
