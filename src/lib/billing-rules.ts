// Pure billing rules (no database, no Stripe) so they can be unit tested.

export type DunningAction = "notify_failed" | "reminder" | "desk_task" | "lock_booking" | "cancel";
export type DunningRules = { dunning_lock_day?: number; dunning_cancel_day?: number };

/** The dunning ladder. Each step runs once, in order, on or after its day. */
export function dunningSteps(rules: DunningRules) {
  const lock = Number(rules.dunning_lock_day ?? 10);
  const cancel = Number(rules.dunning_cancel_day ?? 21);
  return [
    { step: 1, day: 0, actions: ["notify_failed"] as DunningAction[], label: "Payment failed: email + text with update-card link" },
    { step: 2, day: 3, actions: ["reminder"] as DunningAction[], label: "Day 3 reminder" },
    { step: 3, day: 7, actions: ["reminder", "desk_task"] as DunningAction[], label: "Day 7 reminder + front desk call task" },
    { step: 4, day: lock, actions: ["lock_booking"] as DunningAction[], label: `Day ${lock}: booking locked` },
    { step: 5, day: cancel, actions: ["cancel"] as DunningAction[], label: `Day ${cancel}: membership cancelled` },
  ];
}

/** Which steps are due now, given days since the first failure and the last step already done. */
export function dueDunningSteps(daysSinceFailure: number, lastStepDone: number, rules: DunningRules) {
  return dunningSteps(rules).filter((s) => s.step > lastStepDone && daysSinceFailure >= s.day);
}

export function daysBetween(from: Date, to: Date) {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

export type FreezeRules = { freeze_max_weeks?: number; freeze_max_per_year?: number };

/** What a member has left: freezes used in the last 12 months against the gym's yearly limit, and when the next one opens
 *  (12 months after the oldest freeze that still counts). */
export type FreezeAllowance = { perYear: number; used: number; left: number; maxWeeks: number; feeCents: number; nextOpens: string | null };
export function freezeAllowance(rules: FreezeRules & { freeze_fee_cents?: number }, usedDates: string[]): FreezeAllowance {
  const perYear = Number(rules.freeze_max_per_year ?? 2);
  const used = usedDates.length;
  const left = Math.max(0, perYear - used);
  const oldest = [...usedDates].sort()[0];
  const nextOpens = left === 0 && oldest ? addDays(oldest.slice(0, 10), 365) : null;
  return { perYear, used, left, maxWeeks: Number(rules.freeze_max_weeks ?? 8), feeCents: Number(rules.freeze_fee_cents ?? 0), nextOpens };
}

/** Checks a freeze request against the gym's rules. Staff can override (force). */
export function checkFreeze(
  weeks: number,
  freezesInLast12Months: number,
  rules: FreezeRules,
  force = false,
): { ok: true } | { ok: false; error: string } {
  const max = Number(rules.freeze_max_weeks ?? 8);
  const perYear = Number(rules.freeze_max_per_year ?? 2);
  if (!Number.isInteger(weeks) || weeks < 1) return { ok: false, error: "Pick at least 1 week." };
  if (force) return { ok: true };
  if (weeks > max) return { ok: false, error: `Freezes can be up to ${max} weeks.` };
  if (freezesInLast12Months >= perYear) return { ok: false, error: `You can freeze up to ${perYear} times a year. Talk to the front desk if you need more.` };
  return { ok: true };
}

export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Next bill date for a membership paid outside Stripe (cash/check). */
export function nextBillDate(startIso: string, interval: string | null) {
  const d = new Date(`${startIso}T12:00:00Z`);
  if (interval === "week") d.setUTCDate(d.getUTCDate() + 7);
  else if (interval === "year") d.setUTCFullYear(d.getUTCFullYear() + 1);
  else if (interval === "month") d.setUTCMonth(d.getUTCMonth() + 1);
  else return null;
  return d.toISOString().slice(0, 10);
}

/** Person status from their memberships: active beats past due beats frozen. */
export function personStatusFrom(statuses: string[], current: string) {
  if (statuses.includes("active")) return "active";
  if (statuses.includes("past_due")) return "past_due";
  if (statuses.includes("frozen")) return "frozen";
  if (statuses.some((s) => s === "cancelled" || s === "expired")) return current === "former" ? "former" : "cancelled";
  return current;
}

export const CANCEL_REASONS = [
  "Cost",
  "Moving away",
  "Schedule doesn't work",
  "Injury or health",
  "Not getting results",
  "Trying something else",
  "Other",
] as const;

/** One save offer, matched to the reason. */
export function saveOfferFor(reason: string): "freeze" | "downgrade" {
  return reason === "Cost" || reason === "Not getting results" ? "downgrade" : "freeze";
}

export const PLAN_KINDS: { value: string; label: string; recurring: boolean }[] = [
  { value: "recurring", label: "Unlimited (recurring)", recurring: true },
  { value: "per_week", label: "N classes per week (recurring)", recurring: true },
  { value: "pack", label: "Class pack (punch card)", recurring: false },
  { value: "drop_in", label: "Drop-in", recurring: false },
  { value: "intro", label: "Intro offer", recurring: false },
  { value: "trial", label: "Trial", recurring: false },
  { value: "youth", label: "Youth program (recurring)", recurring: true },
  { value: "addon", label: "Add-on (Recovery Room, Nutrition...)", recurring: true },
];

export function isRecurring(interval: string | null | undefined) {
  return !!interval && interval !== "once";
}

export function intervalLabel(interval: string | null | undefined) {
  return interval === "week" ? "/wk" : interval === "month" ? "/mo" : interval === "year" ? "/yr" : "";
}

/** Adds k billing periods, keeping the original day where the month allows (Jan 31 -> Feb 28 -> Mar 31). */
export function addPeriods(iso: string, interval: string, k: number) {
  if (interval === "week") return addDays(iso, 7 * k);
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + (interval === "year" ? 12 * k : k);
  const ny = y + Math.floor(total / 12), nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** First charge here for a member moving from Kilo: their Kilo bill date, rolled forward whole
 *  periods until it's on or after `earliest` (the switch date, and never today or earlier), so no
 *  period is billed twice and none is skipped. With no Kilo date, billing starts on `earliest`. */
export function firstChargeDate(kiloNext: string | null, interval: string | null, earliest: string) {
  if (!kiloNext || !isRecurring(interval)) return earliest;
  let k = 0, d = kiloNext;
  while (d < earliest && k < 1200) { k++; d = addPeriods(kiloNext, interval!, k); }
  return d;
}
