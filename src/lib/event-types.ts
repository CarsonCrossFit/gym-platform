/**
 * Class types, services and appointment types each gym sets up for itself
 * (Settings > Class & appointment types). Pure helpers with no imports so
 * unit tests can load this file directly.
 *
 * gym_settings.programs holds two kinds of entries:
 *   - class types: group classes on the schedule (CrossFit, Comp Class, ...)
 *   - services:    things plans can include that are booked by appointment
 *                  (Personal Training, Recovery Room, Nutrition, ...)
 * Bookable appointment types live in the resources table; ones that need a
 * plan point at a service through resources.plan_key.
 */

export type ProgramLike = {
  key: string; name: string; enabled?: boolean; coming_soon?: boolean;
  color?: string | null; blurb?: string | null; custom?: boolean; type?: "class" | "appointment"; workouts?: boolean;
};

/** Built-in entries that are services, not group classes. */
export const SERVICE_KEYS = ["pt", "recovery", "nutrition"];
/** Built-in class types without daily programming. */
const NO_WORKOUTS = ["open_gym"];
/** Built-ins other features depend on: never removable. */
export const LOCKED_KEYS = ["foundations"];

export const isService = (p: ProgramLike) => (p.type ?? (SERVICE_KEYS.includes(p.key) ? "appointment" : "class")) === "appointment";
export const isClassType = (p: ProgramLike) => !isService(p);
export const hasWorkouts = (p: ProgramLike) => isClassType(p) && (p.workouts ?? !NO_WORKOUTS.includes(p.key));
export const classTypes = <T extends ProgramLike>(ps: T[]) => ps.filter(isClassType);
export const services = <T extends ProgramLike>(ps: T[]) => ps.filter(isService);

/** Calendar colors to pick from (identity only; text stays in ink colors). */
export const COLOR_CHOICES = [
  "#2563eb", "#0891b2", "#059669", "#65a30d", "#ca8a04", "#ea580c",
  "#dc2626", "#db2777", "#9333ea", "#4f46e5", "#64748b", "#78716c",
];
export const BUILTIN_COLOR: Record<string, string> = {
  crossfit: "#2563eb", open_gym: "#64748b", oly: "#9333ea", bootcamp: "#ea580c", youth: "#059669",
  foundations: "#db2777", pt: "#0891b2", recovery: "#ca8a04", nutrition: "#65a30d",
};
const HEX = /^#[0-9a-f]{6}$/i;
export const cleanColor = (c: unknown) => (typeof c === "string" && HEX.test(c.trim()) ? c.trim().toLowerCase() : null);

/** Same key always gets the same color when the gym hasn't picked one. */
export function fallbackColor(key: string) {
  if (BUILTIN_COLOR[key]) return BUILTIN_COLOR[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLOR_CHOICES[h % COLOR_CHOICES.length];
}
export function colorFor(key: string, programs?: ProgramLike[] | null) {
  return cleanColor(programs?.find((p) => p.key === key)?.color) ?? fallbackColor(key);
}

/** A short, stable key from a name ("Strength & Conditioning" -> "strength_conditioning"), unique among `taken`. */
export function keyFor(name: string, taken: Iterable<string>, prefix = "") {
  const used = new Set(taken);
  const base = (prefix + name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")).slice(0, 28).replace(/_+$/, "") || `${prefix}type`;
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}_${i}`)) return `${base}_${i}`;
}

export type Status = "on" | "soon" | "off";
export const statusOf = (p: ProgramLike): Status => (p.coming_soon ? "soon" : p.enabled === false ? "off" : "on");
export const statusFields = (s: Status) => ({ enabled: s !== "off", coming_soon: s === "soon" });
export const STATUS_LABEL: Record<Status, string> = { on: "On", soon: "Coming soon", off: "Off" };

/** Who can book an appointment type in the app. */
export type Booking = "anyone" | "members" | "plan" | "staff";
export const BOOKING_LABEL: Record<Booking, string> = {
  anyone: "Anyone, including new people",
  members: "Members",
  plan: "Members whose plan includes it",
  staff: "Staff books it for them",
};
export const BOOKING_SHORT: Record<Booking, string> = { anyone: "Intro / new people", members: "Members", plan: "On plan", staff: "Staff books" };
export const asBooking = (b: unknown): Booking => (["anyone", "members", "plan", "staff"].includes(String(b)) ? (b as Booking) : "members");

/** What a member sees in the app's appointment list. Non-members only see the ones open to new people. */
export const memberCanSee = (b: Booking, isMember: boolean) => (isMember ? b === "members" || b === "plan" : b === "anyone");

/**
 * Does a plan cover this key? Same rule as booking: a plan with nothing ticked covers every
 * class type but no services; services must be ticked.
 */
export function planCoversKey(allowed: string[] | null | undefined, key: string, programs?: ProgramLike[] | null) {
  const svc = programs?.find((p) => p.key === key);
  const isSvc = svc ? isService(svc) : SERVICE_KEYS.includes(key);
  if ((allowed ?? []).length) return allowed!.includes(key);
  return !isSvc;
}
