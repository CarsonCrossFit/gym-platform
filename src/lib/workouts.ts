// Workout programming, scores and lifts. Shared by the coach screens, the member app and the TV.

export const SECTION_KINDS = [
  { key: "warmup", label: "Warm-up" },
  { key: "skill", label: "Skill" },
  { key: "strength", label: "Strength" },
  { key: "wod", label: "WOD" },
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
export const liftLabel = (k: string | null | undefined) => LIFTS.find((l) => l.key === k)?.label ?? (k ? k.replace(/_/g, " ") : "");

export const DIVISIONS = [
  { key: "rx", label: "Rx" },
  { key: "scaled", label: "Scaled" },
  { key: "foundations", label: "Foundations" },
] as const;
export type Division = (typeof DIVISIONS)[number]["key"];

export type Section = {
  kind: SectionKind; title: string; body: string; score: ScoreType;
  lift?: string | null; reps?: number | null; cap_min?: number | null; scaling?: string | null;
};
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

/** Turns what a member typed into a sortable number + a tidy label. Returns an error message when it can't. */
export function parseScore(type: ScoreType, raw: string): { value: number; display: string } | { error: string } {
  const t = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return { error: "Enter your score." };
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
export function workoutPrograms(programs: { key: string; name: string; enabled?: boolean; coming_soon?: boolean }[]) {
  return programs.filter((p) => p.enabled !== false && !["pt", "recovery", "nutrition", "open_gym"].includes(p.key));
}

export function emptySection(kind: SectionKind = "wod"): Section {
  return { kind, title: "", body: "", score: kind === "wod" ? "time" : kind === "strength" ? "load" : "none", lift: null, reps: null, cap_min: null, scaling: "" };
}
