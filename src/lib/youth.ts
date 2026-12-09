// Youth athlete testing: the default test battery and how to read the numbers.
export type YouthTest = { key: string; label: string; unit: string; better: "lower" | "higher"; hint?: string };

export const DEFAULT_TESTS: YouthTest[] = [
  { key: "sprint_10yd", label: "10-yard sprint", unit: "s", better: "lower", hint: "Hand or laser timed, best of 2" },
  { key: "sprint_40yd", label: "40-yard sprint", unit: "s", better: "lower" },
  { key: "pro_agility", label: "Pro agility (5-10-5)", unit: "s", better: "lower" },
  { key: "vertical_in", label: "Vertical jump", unit: "in", better: "higher" },
  { key: "broad_jump_in", label: "Broad jump", unit: "in", better: "higher" },
  { key: "pushups", label: "Push-ups (1 min)", unit: "reps", better: "higher" },
];

export function testsFor(rules: Record<string, unknown> | null | undefined): YouthTest[] {
  const t = rules?.youth_tests;
  return Array.isArray(t) && t.length ? (t as YouthTest[]) : DEFAULT_TESTS;
}

/** Change from first to latest result, signed so positive = better. */
export function improvement(t: YouthTest, first: number | undefined, last: number | undefined) {
  if (first == null || last == null || first === 0) return null;
  const diff = t.better === "lower" ? first - last : last - first;
  return { diff, pct: (diff / Math.abs(first)) * 100 };
}

export function fmtResult(t: YouthTest, v: number | undefined | null) {
  if (v == null || Number.isNaN(v)) return "—";
  const n = t.unit === "s" ? v.toFixed(2) : Number.isInteger(v) ? String(v) : v.toFixed(1);
  return `${n}${t.unit === "reps" ? "" : " " + t.unit}`;
}

export const YOUTH_TRACKS = [
  { label: "Juniors", min: 7, max: 11 },
  { label: "Prospects", min: 12, max: 14 },
  { label: "Varsity", min: 15, max: 18 },
];
