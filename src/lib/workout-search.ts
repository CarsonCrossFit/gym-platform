// Finds a movement in past workouts ("when did we last deadlift?"). No other src imports: unit tests load this file directly.

type Part = { kind?: string; title?: string; body?: string; levels?: { scaled?: string | null; foundations?: string | null } | null; scaling?: string | null };

/** Common short forms people type, mapped to the words coaches write. */
const ALIAS: Record<string, string[]> = {
  dl: ["deadlift"], deadlifts: ["deadlift"], dead: ["deadlift"],
  bs: ["back squat"], fs: ["front squat"], ohs: ["overhead squat"],
  cj: ["clean & jerk", "clean and jerk"], "c&j": ["clean & jerk", "clean and jerk"],
  hspu: ["handstand push"], t2b: ["toes to bar", "toes-to-bar"], ttb: ["toes to bar", "toes-to-bar"],
  du: ["double under", "double-under"], dus: ["double under", "double-under"], mu: ["muscle up", "muscle-up"],
  kb: ["kettlebell", "kb"], db: ["dumbbell", "db"], wb: ["wall ball", "wall-ball"], c2b: ["chest to bar", "chest-to-bar"],
  sdhp: ["sumo deadlift high pull", "sdhp"], rdl: ["romanian deadlift", "rdl"], pc: ["power clean"], ps: ["power snatch"],
};

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();

/** Each typed word becomes a list of acceptable spellings (any one is enough). Plurals and hyphens don't matter. */
export function searchTerms(q: string): string[][] {
  const t = norm(q).slice(0, 60);
  if (!t) return [];
  if (ALIAS[t]) return [ALIAS[t].map(norm)];
  return t.split(" ").filter(Boolean).map((w) => {
    const base = w.replace(/-/g, " ");
    const opts = new Set([base, base.replace(/(es|s)$/, "")]);
    for (const a of ALIAS[w] ?? []) opts.add(norm(a));
    return [...opts].filter((o) => o.length >= 2 || /\d/.test(o));
  }).filter((o) => o.length);
}

const has = (text: string, terms: string[][]) => { const n = norm(text).replace(/-/g, " "); return terms.every((opts) => opts.some((o) => n.includes(o))); };

/** The parts of a workout that mention every search word, with the lines that do (whole part when only the title matches). */
export function matchWorkout(title: string, sections: Part[], terms: string[][]): { index: number; lines: string[] }[] {
  if (!terms.length) return [];
  const out: { index: number; lines: string[] }[] = [];
  sections.forEach((s, index) => {
    const all = [s.title ?? "", s.body ?? "", s.levels?.scaled ?? "", s.levels?.foundations ?? "", s.scaling ?? ""].join("\n");
    if (!has(all, terms)) return;
    const lines = (s.body ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    const hit = lines.filter((l) => terms.some((opts) => opts.some((o) => norm(l).replace(/-/g, " ").includes(o))));
    out.push({ index, lines: (hit.length ? hit : lines).slice(0, 4) });
  });
  if (!out.length && has(title, terms)) out.push({ index: -1, lines: [] });
  return out;
}
