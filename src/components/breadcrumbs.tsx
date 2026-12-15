"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Breadcrumbs built from the URL. Static sections have names here; pages with an id
 * in the URL (a person, a class, a lead) name themselves with <SetCrumb id label />.
 */
const LABELS: Record<string, string | null> = {
  "/admin": "Today",
  "/admin/people": "People",
  "/admin/people/new": "Add person",
  "/admin/leads": "Leads",
  "/admin/tasks": "My tasks",
  "/admin/schedule": "Schedule",
  "/admin/schedule/session": null,
  "/admin/schedule/book": "Book an appointment",
  "/admin/billing": "Billing",
  "/admin/billing/plans": "Plans",
  "/admin/billing/plans/new": "New plan",
  "/admin/billing/promos": "Promo codes",
  "/admin/messages": "Messages",
  "/admin/marketing": "Marketing",
  "/admin/store": "Store",
  "/admin/store/paid": "Card payment",
  "/admin/workouts": "Workouts",
  "/admin/workouts/announcements": "Announcements",
  "/admin/workouts/challenges": "Challenges",
  "/coach/workouts": "Workouts",
  "/coach/workouts/announcements": "Announcements",
  "/coach/workouts/challenges": "Challenges",
  "/coach/tests": "Athlete tests",
  "/app/workout": "Workout",
  "/app/workout/search": "Search",
  "/app/challenges": "Challenges",
  "/app/stats": "My stats",
  "/app/lifts": "Lifts & PRs",
  "/app/store": "Store",
  "/app/progress": "Progress",
  "/admin/settings/website": "Website & widgets",
  "/admin/settings/xero": "Xero",
  "/admin/settings/go-live": "Go-live",
  "/admin/settings/go-live/payments": "Moving payments",
  "/admin/settings/go-live/launch-kit": "Launch kit",
  "/admin/settings/status": "Status",
  "/admin/settings/plan": "Plan & billing",
  "/admin/settings/data": "Your data",
  "/admin/settings/style": "Style guide",
  "/platform": "Owner console",
  "/platform/gyms": "Gyms",
  "/platform/plans": "Plans",
  "/platform/settings": "Settings",
  "/platform/audit": "Activity log",
  "/admin/help": "Help",
  "/coach/help": "Help",
  "/coach/settings": "Settings",
  "/admin/staff": "Staff",
  "/admin/reports": "Reports",
  "/admin/settings": "Settings",
  "/admin/settings/audit": "Change history",
  "/admin/settings/connections": "Connections",
  "/admin/settings/import": "Import from Kilo",
  "/admin/settings/programs": "Workout levels & hours",
  "/admin/settings/types": "Class & appointment types",
  "/admin/settings/rules": "Rules",
  "/admin/settings/sample-data": "Sample data",
  "/admin/settings/waivers": "Waivers",
  "/coach": "Today",
  "/coach/members": "Members",
  "/coach/class": null,
  "/coach/hours": "My hours",
  "/admin/staff/payroll": null,
  "/app": "Home",
  "/app/schedule": "Schedule",
  "/app/book": "Appointments",
  "/app/checkin": "Check-in code",
  "/app/membership": "Membership",
  "/app/invoices": "Invoices",
  "/app/programs": "",
  "/app/account": "Account",
  "/app/refer": "Bring a friend",
  "/app/messages": "Messages",
  "/admin/marketing/campaigns": "Campaigns",
  "/admin/marketing/campaigns/new": "New campaign",
  "/admin/marketing/automations": "Automations",
  "/admin/marketing/segments": "Segments",
  "/admin/marketing/segments/new": "New segment",
  "/admin/marketing/pages": "Pages & events",
  "/admin/marketing/pages/new": "New page",
  "/admin/marketing/events": "Events",
  "/admin/marketing/events/new": "New event",
};

type Ctx = { labels: Record<string, string>; set: (id: string, label: string) => void };
const CrumbContext = createContext<Ctx | null>(null);

export function CrumbProvider({ children }: { children: React.ReactNode }) {
  const [labels, setLabels] = useState<Record<string, string>>({});
  // `set` and the context value must stay the same between renders: SetTail/SetCrumb run their
  // effects whenever the context changes, and a new object each render made them loop forever
  // (that froze the Messages screen while a conversation was open).
  const set = useCallback((id: string, label: string) => setLabels((l) => (l[id] === label ? l : { ...l, [id]: label })), []);
  const value = useMemo(() => ({ labels, set }), [labels, set]);
  return <CrumbContext.Provider value={value}>{children}</CrumbContext.Provider>;
}

/**
 * Adds one more crumb after the current page, for screens that open a detail with a
 * query string (e.g. a conversation in Messages). The crumb before it links back to the list.
 */
export function SetTail({ label }: { label: string }) {
  const set = useContext(CrumbContext)?.set;
  const path = usePathname();
  useEffect(() => {
    set?.("__tail", `${path}\u0000${label}`);
    return () => set?.("__tail", "");
  }, [set, path, label]);
  return null;
}

/** Names the current page's id segment in the breadcrumbs (e.g. a person's name). */
export function SetCrumb({ id, label }: { id: string; label: string }) {
  const set = useContext(CrumbContext)?.set;
  useEffect(() => { set?.(id, label); }, [set, id, label]);
  return null;
}

export function crumbsFor(path: string, labels: Record<string, string>) {
  const parts = path.split("/").filter(Boolean);
  const out: { href: string; label: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const href = "/" + parts.slice(0, i + 1).join("/");
    if (href in LABELS) {
      const l = LABELS[href];
      if (l) out.push({ href, label: l });
      continue;
    }
    out.push({ href, label: labels[parts[i]] ?? "Details" });
  }
  return out;
}

export function Breadcrumbs({ hideOn = [], className }: { hideOn?: string[]; className?: string }) {
  const path = usePathname();
  const ctx = useContext(CrumbContext);
  if (hideOn.includes(path)) return null;
  const items = crumbsFor(path, ctx?.labels ?? {});
  const [tailPath, tailLabel] = (ctx?.labels.__tail ?? "").split("\u0000");
  if (tailLabel && tailPath === path) items.push({ href: `${path}#tail`, label: tailLabel });
  if (items.length < 2) return null;
  return (
    <nav aria-label="Breadcrumb" className={cn("text-sm overflow-x-auto scrollbar-none max-sm:-my-2", className)}>
      <ol className="flex items-center gap-1 whitespace-nowrap text-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={c.href} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight size={14} className="shrink-0 text-zinc-400" aria-hidden />}
              {last ? <span aria-current="page" className="font-medium text-ink truncate max-w-[16rem]">{c.label}</span>
                : <Link href={c.href} className="inline-flex items-center min-h-11 sm:min-h-0 sm:py-1 hover:text-ink hover:underline underline-offset-2 truncate max-w-[12rem]">{c.label}</Link>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
