// Reading PR and results history exported from another app (Fenyx Core / Base44, Wodify, a spreadsheet).
// Pure helpers so they can be unit tested.

const LIFT_ALIASES: [string, string[]][] = [
  ["clean_and_jerk", ["clean and jerk", "clean & jerk", "clean jerk", "c&j", "c and j", "cnj", "c j"]],
  ["power_snatch", ["power snatch"]],
  ["power_clean", ["power clean"]],
  ["overhead_squat", ["overhead squat", "ohs"]],
  ["front_squat", ["front squat", "fs"]],
  ["back_squat", ["back squat", "squat", "bs"]],
  ["push_press", ["push press"]],
  ["strict_press", ["strict press", "shoulder press", "press", "military press", "overhead press", "ohp"]],
  ["bench_press", ["bench press", "bench"]],
  ["deadlift", ["deadlift", "dead lift", "conventional deadlift", "dl"]],
  ["snatch", ["snatch", "squat snatch", "full snatch"]],
  ["clean", ["clean", "squat clean", "full clean"]],
  ["jerk", ["jerk", "split jerk"]],
];

const clean = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\b\d+\s*-?\s*(rm|rep max|reps? max|reps?)\b/g, " ")
  .replace(/\b(1rm|max|pr|best|heavy|heavy single)\b/g, " ").replace(/[_\-/]+/g, " ").replace(/\s+/g, " ").trim();

/** "Back Squat 3RM" -> "back_squat"; unknown names become a tidy key ("Turkish get-up" -> "turkish_get_up"). */
export function liftKey(name: string): string {
  const n = clean(name);
  for (const [key, aliases] of LIFT_ALIASES) if (aliases.includes(n)) return key;
  return n.replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "lift";
}

/** Reps from a reps column ("3", "3RM", "3 reps") or, failing that, from the lift name ("Back squat (5RM)"). Default 1. */
export function repsOf(reps: string | undefined, name = ""): number {
  const fromCol = reps?.match(/\d+/);
  if (fromCol) return Number(fromCol[0]);
  const m = name.toLowerCase().match(/(\d+)\s*-?\s*(rm|rep max|reps? max|reps?)\b/);
  return m ? Number(m[1]) : 1;
}

/** "225", "225 lb", "102.5kg" (with or without a unit column) -> pounds. Null when it isn't a weight (a time, reps, meters). */
export function weightLb(value: string | undefined, unit?: string): number | null {
  if (!value) return null;
  const m = value.trim().match(/^([\d,]*\.?\d+)\s*(lb|lbs|pounds?|#|kg|kgs|kilos?)?$/i);
  if (!m) return null;
  const u = (m[2] || unit || "lb").toLowerCase().trim();
  if (unit && !/^(lb|lbs|pounds?|#|kg|kgs|kilos?|)$/i.test(unit.trim())) return null;   // e.g. unit "sec", "reps", "cal"
  const n = Number(m[1].replace(/,/g, ""));
  if (!(n > 0)) return null;
  const lb = /^kg|kilo/.test(u) ? n * 2.20462 : n;
  return Math.round(lb * 10) / 10;
}

type Lvl = { key: string; name: string; retired?: boolean };
const DEFAULT_LVLS: Lvl[] = [{ key: "rx", name: "Rx" }, { key: "scaled", name: "Scaled" }, { key: "foundations", name: "Foundations" }];
/**
 * Which of the gym's levels a result belongs to: a level named the same (or its key) first, then a best guess
 * from "Rx", "RX+", "true", "Scaled", "Advanced", "Beginner", ... (top level, the one below it, the lowest).
 * Null if blank or unknown.
 */
export function divisionOf(v: string | undefined, levels: Lvl[] = DEFAULT_LVLS): string | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9+]+/g, "");
  const named = levels.find((l) => norm(l.name) === norm(s) || l.key === s);
  if (named) return named.key;
  const act = levels.filter((l) => !l.retired);
  if (!act.length) return null;
  const top = act[0].key, second = (act[1] ?? act[0]).key, lowest = act[act.length - 1].key;
  if (/^(rx\+?|yes|y|true|1|advanced|elite|competitor)$/.test(s)) return top;
  if (/found|beginner|starter|novice|level 1/.test(s)) return lowest;
  if (/^(no|n|false|0)$/.test(s) || /scal|intermediate|modified|level 2/.test(s)) return second;
  if (/rx/.test(s)) return top;
  return null;
}
