// Gym sign-up helpers (no imports: unit-tested).
export const TIME_ZONES: { value: string; label: string }[] = [
  { value: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { value: "America/Denver", label: "Mountain (Denver)" },
  { value: "America/Phoenix", label: "Arizona (Phoenix)" },
  { value: "America/Chicago", label: "Central (Chicago)" },
  { value: "America/New_York", label: "Eastern (New York)" },
  { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
  { value: "America/Toronto", label: "Canada Eastern (Toronto)" },
  { value: "America/Vancouver", label: "Canada Pacific (Vancouver)" },
  { value: "Europe/London", label: "UK (London)" },
  { value: "Australia/Sydney", label: "Australia Eastern (Sydney)" },
];

export function slugify(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "gym";
}

/** First free web address: carson-crossfit, carson-crossfit-2, ... */
export function uniqueSlug(base: string, taken: Set<string>) {
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) { const s = `${base.slice(0, 36)}-${i}`; if (!taken.has(s)) return s; }
  return `${base.slice(0, 30)}-${Date.now().toString(36)}`;
}

export const RESERVED_SLUGS = new Set(["admin", "app", "api", "www", "start", "setup", "login", "platform", "support", "help", "billing", "status", "mail", "demo"]);

/** Suggest a plan from how many members the gym has. */
export function suggestPlan(members: number) {
  if (members <= 75) return "starter";
  if (members <= 200) return "growth";
  return "pro";
}
