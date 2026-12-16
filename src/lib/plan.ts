// The gym's software plan (Phase 9): which features it has, trial / status, limits.
export type FeatureKey = "workouts" | "community" | "automations" | "marketing" | "store" | "youth" | "payroll" | "reports_plus" | "xero" | "custom_domain" | "api" | "calls";

export const FEATURES: { key: FeatureKey; label: string }[] = [
  { key: "workouts", label: "Workouts, scores and leaderboards" },
  { key: "community", label: "Fist bumps, challenges and member stats" },
  { key: "automations", label: "Automations (welcome, win-back, birthdays)" },
  { key: "marketing", label: "Email and text campaigns" },
  { key: "store", label: "Store and point of sale" },
  { key: "youth", label: "Youth program (age groups, parent reports)" },
  { key: "payroll", label: "Staff hours and payroll export" },
  { key: "reports_plus", label: "Advanced reports" },
  { key: "xero", label: "Xero accounting sync" },
  { key: "custom_domain", label: "Your own web address" },
  { key: "api", label: "API access" },
  { key: "calls", label: "Phone calls (click to call, voicemail, missed-call texts)" },
];
export const featureLabel = (k: string) => FEATURES.find((f) => f.key === k)?.label ?? k;

export type Account = {
  plan: string;
  plan_name: string;
  status: "trial" | "active" | "past_due" | "read_only" | "cancelled" | "comped";
  trial_ends_at: string | null;
  features: string[];
  read_only: boolean;
};

/** Before Phase 9 every gym had everything: keep that when the account can't be read. */
export const FULL_ACCOUNT: Account = { plan: "pro", plan_name: "Pro", status: "comped", trial_ends_at: null, features: FEATURES.map((f) => f.key), read_only: false };

export const has = (a: Account | null | undefined, f: FeatureKey) => !a || a.features.includes(f);

/** Which plan first includes a feature, for "Part of the Growth plan" prompts. */
export function planFor(plans: { key: string; name: string; features: string[]; sort: number }[], f: FeatureKey) {
  return [...plans].sort((a, b) => a.sort - b.sort).find((p) => p.features.includes(f)) ?? null;
}

/** Nav sections that need a feature. */
export const SECTION_FEATURE: Record<string, FeatureKey> = {
  "/admin/marketing": "marketing",
  "/admin/store": "store",
  "/admin/staff/payroll": "payroll",
  "/admin/settings/xero": "xero",
  "/admin/settings/calls": "calls",
};

export function trialDaysLeft(a: Account, now = Date.now()) {
  if (a.status !== "trial" || !a.trial_ends_at) return null;
  return Math.max(0, Math.ceil((new Date(a.trial_ends_at).getTime() - now) / 86_400_000));
}

export const STATUS_LABEL: Record<Account["status"], string> = {
  trial: "Free trial", active: "Active", past_due: "Payment failed", read_only: "Read-only (unpaid)", cancelled: "Cancelled", comped: "Free (your own gym)",
};
