import Link from "@/components/link";
import { Loader2, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidElement, type ComponentProps, type ReactNode } from "react";

/* ---------- Button ---------- */
/**
 * Four button looks, used everywhere (see Settings > Style guide):
 * primary (one per screen, the main action), secondary (outlined), ghost (quiet), danger (deletes/refunds).
 * "outline" is the same look as secondary (older name, kept so nothing breaks).
 * Phones and touch screens get 44px-tall buttons.
 */
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-[color,background-color,border-color,transform,filter] active:scale-[0.98] active:brightness-95 disabled:opacity-50 disabled:pointer-events-none aria-disabled:opacity-50 whitespace-nowrap select-none touch-manipulation";
const secondary = "border border-line-strong bg-surface text-ink hover:bg-subtle";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-brand text-brand-fg hover:brightness-95",
  secondary,
  outline: secondary,
  ghost: "text-ink hover:bg-black/5",
  danger: "bg-red-600 text-white hover:bg-red-700",
};
const btnSizes = {
  sm: "h-9 px-3 max-sm:h-11 pointer-coarse:h-11",
  md: "h-10 px-4 max-sm:h-11 pointer-coarse:h-11",
  lg: "h-12 px-5 text-base",
};
export function buttonClass(variant: BtnVariant = "primary", size: keyof typeof btnSizes = "md", className?: string) {
  return cn(btnBase, btnVariants[variant], btnSizes[size], className);
}
/**
 * Button states: pressed (darkens and shrinks a touch), busy (spinner + a word like "Booking…", can't be pressed again),
 * done (a tick + "Booked" for a moment), disabled (faded). For an async action with all of these, use ActionButton.
 */
export function Button({
  variant = "primary", size = "md", className, busy, done, children, disabled, ...props
}: ComponentProps<"button"> & { variant?: BtnVariant; size?: keyof typeof btnSizes; busy?: boolean | string; done?: string }) {
  // A disabled button with a reason (title) stays tappable and says why (handled in PhoneHelpers), instead of silently doing nothing.
  const why = disabled && !busy && props.title ? props.title : undefined;
  return (
    <button className={buttonClass(variant, size, className)} disabled={why ? undefined : disabled || !!busy} aria-busy={busy ? true : undefined} {...props}
      {...(why ? { "aria-disabled": true, "data-why": why, type: "button" as const } : {})}>
      {busy ? <><Loader2 size={16} className="animate-spin" aria-hidden />{typeof busy === "string" ? busy : children}</>
        : done ? <><Check size={16} aria-hidden />{done}</> : children}
    </button>
  );
}
export function ButtonLink({
  variant = "primary", size = "md", className, ...props
}: ComponentProps<typeof Link> & { variant?: BtnVariant; size?: keyof typeof btnSizes }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

/* ---------- Form fields ---------- */
/** Inputs are 16px on phones (so iPhones don't zoom in) and 44px tall on touch screens. */
const fieldBase =
  "w-full rounded-lg border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 ring-brand focus:border-brand transition-colors aria-[invalid=true]:border-red-500";
const KEYBOARD: Record<string, ComponentProps<"input">["inputMode"]> = { email: "email", tel: "tel", number: "decimal", url: "url", search: "search" };
/** Text box. Picks the right phone keyboard from its type (email, tel, number, url, search) unless told otherwise. */
export function Input({ className, ...p }: ComponentProps<"input">) {
  return <input className={cn(fieldBase, "h-11 sm:h-10 pointer-coarse:h-11", className)} inputMode={p.type ? KEYBOARD[p.type] : undefined}
    autoCapitalize={p.type === "email" || p.type === "url" ? "off" : undefined} spellCheck={p.type === "email" || p.type === "url" ? false : undefined} {...p} />;
}
export function Textarea({ className, ...p }: ComponentProps<"textarea">) {
  return <textarea className={cn(fieldBase, "py-2.5 min-h-24", className)} {...p} />;
}
export function Select({ className, ...p }: ComponentProps<"select">) {
  return <select className={cn(fieldBase, "h-11 sm:h-10 pointer-coarse:h-11 pr-8", className)} {...p} />;
}
export function Label({ className, ...p }: ComponentProps<"label">) {
  return <label className={cn("block text-sm font-medium text-ink mb-1.5", className)} {...p} />;
}
/** Label above, the field, then a hint or an error under it. A single field is wrapped in its label so it is always named. */
export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  const single = isValidElement(children) && ([Input, Select, Textarea, "input", "select", "textarea"] as unknown[]).includes(children.type);
  const note = error ? <p className="mt-1 text-sm text-red-700" role="alert">{error}</p> : hint && <p className="mt-1 text-xs text-muted">{hint}</p>;
  if (!single) {
    // a group (radio buttons, two inputs side by side): a label inside would only name the first control
    return (
      <div className={className} role="group" aria-label={label}>
        <p className="block text-sm font-medium text-ink mb-1.5">{label}</p>
        {children}
        {note}
      </div>
    );
  }
  return (
    <div className={className}>
      <label className="block">
        <span className="block text-sm font-medium text-ink mb-1.5">{label}</span>
        {children}
      </label>
      {note}
    </div>
  );
}
export function Toggle({ name, defaultChecked, label, hint }: { name: string; defaultChecked?: boolean; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none py-1 min-h-11 sm:min-h-0">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
      <span className="mt-0.5 relative h-6 w-10 shrink-0 rounded-full bg-zinc-300 transition peer-checked:bg-brand after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:after:transition peer-checked:after:translate-x-4" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/* ---------- Surfaces ---------- */
/** Cards: white, 1px border, 12px corners, no shadow (shadows are only for things that float). */
export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl border border-line bg-surface", className)} {...p} />;
}
export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div>
        <h2 className="font-semibold text-base">{title}</h2>
        {subtitle && <p className="text-sm text-muted mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6">
      {/* "back" links are covered by the breadcrumbs in the app shells now */}
      {back && <span hidden data-back={back.href} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-muted mt-1">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/* ---------- Badges ---------- */
const tones = {
  gray: "bg-zinc-100 text-zinc-700",
  outline: "bg-transparent text-muted ring-line-strong",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  yellow: "bg-amber-50 text-amber-800 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/15",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/15",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/15",
  brand: "bg-brand-soft text-brand-strong",
};
export type Tone = keyof typeof tones;
export function Badge({ tone = "gray", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex max-w-full items-center gap-1 whitespace-nowrap max-sm:whitespace-normal rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-black/5", tones[tone], className)}>{children}</span>;
}
/** Fixed status colors, the same on every screen: Active green, Trial blue, Frozen gray, Past due amber, Cancelled gray outline, Lead purple. */
export const statusTone: Record<string, Tone> = {
  lead: "violet", trial: "blue", trialing: "blue", active: "green", frozen: "gray", paused: "gray", past_due: "yellow",
  cancelled: "outline", canceled: "outline", former: "outline", ended: "outline", pending: "gray",
};
/** Plain words for a status key: past_due -> "Past due". */
export function statusLabel(s: string | null | undefined) {
  if (!s) return "—";
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  return <Badge tone={statusTone[status ?? ""] ?? "gray"} className={className}>{statusLabel(status)}</Badge>;
}
/** Green / yellow / red attendance risk. Always shown with a word (never color alone) unless `word={false}` where the word is already next to it. */
export function RiskDot({ risk, word = true }: { risk: string; word?: boolean }) {
  const c = risk === "red" ? "bg-red-500" : risk === "yellow" ? "bg-amber-400" : "bg-emerald-500";
  const label = risk === "red" ? "At risk" : risk === "yellow" ? "Watch" : "On track";
  if (!word) return <span role="img" title={label} aria-label={label} className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", c)} />;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-normal text-muted">
      <span aria-hidden className={cn("inline-block h-2.5 w-2.5 shrink-0 rounded-full", c)} />{label}
    </span>
  );
}

/* ---------- Avatar ---------- */
export function Avatar({ name, src, size = 36 }: { name: string; src?: string | null; size?: number }) {
  const ini = name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-strong font-semibold" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {ini}
    </span>
  );
}

/* ---------- Stat + empty ---------- */
export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "up" | "down" }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      {hint && <p className={cn("mt-1 text-xs", tone === "down" ? "text-red-600" : tone === "up" ? "text-emerald-600" : "text-muted")}>{hint}</p>}
    </Card>
  );
}
export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-12 px-6">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-subtle text-muted">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {body && <p className="text-sm text-muted mt-1 max-w-sm">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------- Tabs (link based, so each tab has its own URL) ---------- */
export function Tabs({ tabs, active, base }: { tabs: { key: string; label: string; count?: number }[]; active: string; base: string }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line -mx-1 px-1 scrollbar-none">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={`${base}?tab=${t.key}`}
          scroll={false}
          className={cn(
            "relative inline-flex items-center min-h-11 whitespace-nowrap px-3 text-sm font-medium text-muted hover:text-ink",
            active === t.key && "text-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand",
          )}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 text-xs text-muted">{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}

export function Notice({ tone = "yellow", title, children, action }: { tone?: "yellow" | "red" | "blue" | "green"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const t = { yellow: "bg-amber-50 border-amber-200 text-amber-900", red: "bg-red-50 border-red-200 text-red-900", blue: "bg-sky-50 border-sky-200 text-sky-900", green: "bg-emerald-50 border-emerald-200 text-emerald-900" }[tone];
  return (
    <div className={cn("rounded-lg border px-4 py-3 flex flex-wrap items-center gap-3 justify-between", t)}>
      <div>
        <p className="font-semibold text-sm">{title}</p>
        {children && <div className="text-sm opacity-90">{children}</div>}
      </div>
      {action}
    </div>
  );
}

/* ---------- Loading placeholders (instead of spinners) ---------- */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-lg", className)} />;
}
/** A whole-page placeholder: a header line, a row of tiles and a list. Used by loading.tsx files. */
export function PageSkeleton({ tiles = 4, rows = 6 }: { tiles?: number; rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-6" data-page-skeleton>
      <Skeleton className="h-8 w-48" />
      {tiles > 0 && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: tiles }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      )}
      <div className="rounded-xl border border-line bg-surface divide-y divide-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3 p-4">
            <Skeleton className="h-9 w-9 rounded-full" />
            <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-1/3" /><Skeleton className="h-3 w-1/5" /></div>
          </div>
        ))}
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
