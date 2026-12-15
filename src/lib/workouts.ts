// Workout programming, scores and lifts. Shared by the coach screens, the member app and the TV.

export const SECTION_KINDS = [
  { key: "warmup", label: "Warm-up" },
  { key: "skill", label: "Skill" },
  { key: "strength", label: "Strength" },
  { key: "gymnastics", label: "Gymnastics" },
  { key: "wod", label: "WOD" },
  { key: "interval", label: "Intervals" },
  { key: "accessory", label: "Accessory" },
  { key: "cooldown", label: "Cool-down" },
  { key: "other", label: "Other" },
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number]["key"];

export const SCORE_TYPES = [
  { key: "none", label: "Not scored" },
  { key: "time", label: "For time (mm:ss)" },
  { key: "rounds_reps", label: "Rounds + reps" },
  { key: "load", label: "Weight (lb)" },
  { key: "reps", label: "Reps" },
] as const;
export type ScoreType = (typeof SCORE_TYPES)[number]["key"];

/** How a part is run. Picking one fills in a sensible score type; the coach can still change it. */
export const FORMATS = [
  { key: "", label: "No format", score: null, minutes: "" },
  { key: "for_time", label: "For time", score: "time", minutes: "Time cap (min)" },
  { key: "amrap", label: "AMRAP", score: "rounds_reps", minutes: "AMRAP minutes" },
  { key: "emom", label: "EMOM", score: "none", minutes: "EMOM minutes" },
  { key: "intervals", label: "Intervals", score: "reps", minutes: "Total minutes" },
  { key: "tabata", label: "Tabata", score: "reps", minutes: "Total minutes" },
  { key: "sets_reps", label: "Sets x reps", score: "load", minutes: "" },
  { key: "max_reps", label: "Max reps", score: "reps", minutes: "Time cap (min)" },
  { key: "practice", label: "Skill work", score: "none", minutes: "Minutes" },
] as const;
export type Format = (typeof FORMATS)[number]["key"];
export const formatOf = (k: string | null | undefined) => FORMATS.find((f) => f.key === (k ?? "")) ?? FORMATS[0];
export function minutesLabel(s: { format?: string | null; score: string }) {
  const f = formatOf(s.format);
  if (f.minutes) return f.minutes;
  return s.score === "time" || s.score === "rounds_reps" || s.score === "reps" ? "Time cap (min)" : "";
}

/** Rx / Scaled / Foundations line up with the score divisions members pick. */
export const LEVELS = [
  { key: "rx", label: "Rx" },
  { key: "scaled", label: "Scaled" },
  { key: "foundations", label: "Foundations" },
] as const;

export const LIFTS = [
  { key: "snatch", label: "Snatch", oly: true },
  { key: "clean_and_jerk", label: "Clean & jerk", oly: true },
  { key: "clean", label: "Clean", oly: true },
  { key: "jerk", label: "Jerk", oly: true },
  { key: "power_snatch", label: "Power snatch", oly: true },
  { key: "power_clean", label: "Power clean", oly: true },
  { key: "front_squat", label: "Front squat", oly: false },
  { key: "back_squat", label: "Back squat", oly: false },
  { key: "overhead_squat", label: "Overhead squat", oly: false },
  { key: "deadlift", label: "Deadlift", oly: false },
  { key: "strict_press", label: "Strict press", oly: false },
  { key: "push_press", label: "Push press", oly: false },
  { key: "bench_press", label: "Bench press", oly: false },
] as const;
export const liftLabel = (k: string | null | undefined) => LIFTS.find((l) => l.key === k)?.label ?? (k ? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");

export const DIVISIONS = [
  { key: "rx", label: "Rx" },
  { key: "scaled", label: "Scaled" },
  { key: "foundations", label: "Foundations" },
] as const;
export type Division = (typeof DIVISIONS)[number]["key"];

/** What this gym calls its three levels (Settings > Programs & levels), e.g. Advanced / Intermediate / Beginner.
 *  Stored as rules.level_rx / level_scaled / level_foundations; the keys underneath never change. */
export type LevelNames = Record<Division, string>;
export const DEFAULT_LEVEL_NAMES: LevelNames = { rx: "Rx", scaled: "Scaled", foundations: "Foundations" };
export function levelNames(rules?: Record<string, unknown> | null): LevelNames {
  const pick = (k: Division) => { const v = String(rules?.[`level_${k}`] ?? "").trim(); return v ? v.slice(0, 24) : DEFAULT_LEVEL_NAMES[k]; };
  return { rx: pick("rx"), scaled: pick("scaled"), foundations: pick("foundations") };
}
export const levelOptions = (names: LevelNames = DEFAULT_LEVEL_NAMES) => DIVISIONS.map((d) => ({ key: d.key, label: names[d.key] }));

export type Section = {
  kind: SectionKind; title: string; body: string; score: ScoreType;
  lift?: string | null; reps?: number | null; cap_min?: number | null; scaling?: string | null;
  /** How it's run (AMRAP, EMOM...). cap_min holds its minutes. */
  format?: Format | null;
  /** Side-by-side versions. When set, body is the Rx version. */
  levels?: { scaled?: string | null; foundations?: string | null } | null;
  /** Show the levels one under another (each full width) instead of side by side. */
  stack?: boolean | null;
  /** Show this part on the gym TV (default yes). */
  tv?: boolean | null;
};
export const hasLevels = (s: Section) => !!(s.levels && (s.levels.scaled?.trim() || s.levels.foundations?.trim()));
/** Long versions read better stacked: pick that when any version runs past 10 lines or 450 characters. */
export const longLevels = (texts: (string | null | undefined)[]) => texts.some((t) => !!t && (t.split("\n").length > 10 || t.length > 450));
/** "AMRAP 12" / "For time · 15 min cap" / "EMOM 10" */
export function formatLine(s: Section) {
  const f = formatOf(s.format);
  if (!f.key) return s.cap_min ? `${s.cap_min} min cap` : "";
  if (!s.cap_min) return f.label;
  if (f.key === "for_time" || f.key === "max_reps") return `${f.label} · ${s.cap_min} min cap`;
  return `${f.label} ${s.cap_min}${f.key === "amrap" || f.key === "emom" ? "" : " min"}`;
}
export type Workout = {
  id: string; gym_id: string; program_key: string; day: string; title: string | null; sections: Section[];
  benchmark: string | null; is_published: boolean; visible_from: string | null;
};

export function sectionLabel(s: Section) {
  return s.title || SECTION_KINDS.find((k) => k.key === s.kind)?.label || "Part";
}
export function scoreHint(s: Section) {
  switch (s.score) {
    case "time": return "Your time, like 7:42";
    case "rounds_reps": return "Rounds + reps, like 6+12";
    case "load": return `Weight in lb${s.lift ? ` (${liftLabel(s.lift)}${s.reps && s.reps > 1 ? ` ${s.reps}RM` : ""})` : ""}`;
    case "reps": return "Total reps";
    default: return "";
  }
}

/** Capped "for time" scores are stored from here up (way past any real time). */
export const CAPPED = 1_000_000;

/** Reads "Capped: 4 + 12" / "Capped: 4 rounds" / "Capped: 12 reps" back into rounds and reps. */
export function cappedParts(display: string | null | undefined): { rounds: string; reps: string } | null {
  const m = (display ?? "").match(/^Capped: (?:(\d+) \+ (\d+)|(\d+) rounds|(\d+) reps)$/);
  if (!m) return null;
  return { rounds: m[1] ?? m[3] ?? "", reps: m[2] ?? m[4] ?? "" };
}

/** Turns what a member typed into a sortable number + a tidy label. Returns an error message when it can't. */
export function parseScore(type: ScoreType, raw: string): { value: number; display: string } | { error: string } {
  const t = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return { error: "Enter your score." };
  if (type === "time" && t.startsWith("cap")) {
    // Didn't finish under the cap: rounds + reps done. Saved above every finished time, more work = better (lower) value,
    // so the time-ascending leaderboard and PR checks put it after all finishers in the right order.
    const m = t.slice(3).replace(/^[:·-]/, "").match(/^(\d+)?(?:\+(\d+))?$/);
    if (!m || (m[1] === undefined && m[2] === undefined)) return { error: "Enter the rounds and reps you finished." };
    const r = Number(m[1] ?? 0), reps = Number(m[2] ?? 0);
    if (r > 999 || reps > 999) return { error: "That's a lot. Check the numbers." };
    if (!r && !reps) return { error: "Enter the rounds and reps you finished." };
    const work = r * 1000 + reps;
    return { value: CAPPED + (999999 - work), display: `Capped: ${r ? (reps ? `${r} + ${reps}` : `${r} rounds`) : `${reps} reps`}` };
  }
  if (type === "time") {
    const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$|^(\d+):(\d{2})$|^(\d+)$/);
    if (!m) return { error: "Use minutes:seconds, like 7:42." };
    let sec: number;
    if (m[6]) sec = Number(m[6]) * 60;                                  // "8" = 8 minutes
    else if (m[4] !== undefined) sec = Number(m[4]) * 60 + Number(m[5]);
    else sec = Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    if ((m[5] && Number(m[5]) > 59) || (m[3] && Number(m[3]) > 59)) return { error: "Seconds go up to 59." };
    if (sec <= 0) return { error: "Enter your time." };
    return { value: sec, display: fmtSeconds(sec) };
  }
  if (type === "rounds_reps") {
    const m = t.match(/^(\d+)(?:\+(\d+))?$/);
    if (!m) return { error: "Use rounds+reps, like 6+12." };
    const r = Number(m[1]), reps = Number(m[2] ?? 0);
    if (reps > 999) return { error: "That's a lot of extra reps. Check the number." };
    return { value: r * 1000 + reps, display: reps ? `${r} + ${reps}` : `${r} rounds` };
  }
  if (type === "load") {
    const n = Number(t.replace(/lbs?$/, ""));
    if (!Number.isFinite(n) || n <= 0 || n >= 2000) return { error: "Enter the weight in pounds." };
    return { value: n, display: `${+n.toFixed(2)} lb` };
  }
  if (type === "reps") {
    const n = Number(t.replace(/reps?$/, ""));
    if (!Number.isInteger(n) || n < 0 || n > 100000) return { error: "Enter a whole number of reps." };
    return { value: n, display: `${n} reps` };
  }
  return { error: "That part isn't scored." };
}

export function fmtSeconds(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Percentages of a max, rounded to the nearest 5 lb (what you can actually load). */
export function percentTable(max: number, pcts = [50, 60, 65, 70, 75, 80, 85, 90, 95, 100]) {
  return pcts.map((p) => ({ pct: p, exact: (max * p) / 100, load: Math.round((max * p) / 100 / 5) * 5 }));
}

/** Programs that get workouts (classes, not appointments). */
/** Class types with daily programming (Settings > Class & appointment types > "Has daily workouts"). */
export function workoutPrograms<T extends { key: string; name: string; enabled?: boolean; coming_soon?: boolean; type?: "class" | "appointment"; workouts?: boolean }>(programs: T[]) {
  // same rule as hasWorkouts() in event-types.ts (kept here because unit tests load this file on its own)
  const service = (p: T) => (p.type ?? (["pt", "recovery", "nutrition"].includes(p.key) ? "appointment" : "class")) === "appointment";
  return programs.filter((p) => p.enabled !== false && !service(p) && (p.workouts ?? p.key !== "open_gym"));
}

export function emptySection(kind: SectionKind = "wod"): Section {
  const score: ScoreType = kind === "wod" ? "time" : kind === "strength" ? "load" : kind === "interval" ? "reps" : "none";
  const format: Format = kind === "wod" ? "for_time" : kind === "strength" ? "sets_reps" : kind === "interval" ? "intervals" : kind === "skill" || kind === "gymnastics" ? "practice" : "";
  return { kind, title: "", body: "", score, format, lift: null, reps: null, cap_min: null, scaling: "", levels: null };
}
