// Reads a workout written the way a coach writes it on the whiteboard and works out the settings:
// format (AMRAP, EMOM, For time...), minutes / time cap, how members score it, and the PR lift.
// Also splits a pasted whole workout into parts, and holds the classic benchmark library.
// No other src imports: unit tests load this file directly.

export type SmartKind = "warmup" | "skill" | "strength" | "gymnastics" | "wod" | "interval" | "accessory" | "cooldown" | "other";
export type SmartFormat = "" | "for_time" | "amrap" | "emom" | "intervals" | "tabata" | "sets_reps" | "max_reps" | "practice";
export type SmartScore = "none" | "time" | "rounds_reps" | "load" | "reps";
export type Guess = { format: SmartFormat; cap_min: number | null; score: SmartScore; lift: string | null; reps: number | null; why: string[] };

/** Lift names people write, longest first so "power clean" wins over "clean". Keys match LIFTS in workouts.ts. */
const LIFT_WORDS: [RegExp, string][] = [
  [/\bclean\s*(?:&|and|\+)\s*jerk\b|\bc\s*&\s*j\b/i, "clean_and_jerk"],
  [/\bpower\s+snatch(?:es)?\b/i, "power_snatch"],
  [/\bpower\s+clean(?:s)?\b/i, "power_clean"],
  [/\bsquat\s+snatch(?:es)?\b|\bsnatch(?:es)?\b/i, "snatch"],
  [/\bsquat\s+clean(?:s)?\b|\bclean(?:s)?\b/i, "clean"],
  [/\bsplit\s+jerk(?:s)?\b|\bpush\s+jerk(?:s)?\b|\bjerk(?:s)?\b/i, "jerk"],
  [/\bfront\s+squat(?:s)?\b/i, "front_squat"],
  [/\bback\s+squat(?:s)?\b/i, "back_squat"],
  [/\boverhead\s+squat(?:s)?\b|\bohs\b/i, "overhead_squat"],
  [/\bdead\s*lift(?:s)?\b/i, "deadlift"],
  [/\bstrict\s+press(?:es)?\b|\bshoulder\s+press(?:es)?\b/i, "strict_press"],
  [/\bpush\s+press(?:es)?\b/i, "push_press"],
  [/\bbench(?:\s+press)?(?:es)?\b/i, "bench_press"],
];
/** Words that mean a lift name is only part of something else (no PR for these). */
const NOT_A_MAX = /\b(romanian|rdl|stiff|sumo|high\s*pull|deficit|pause|tempo|hang|block|muscle|tall|drop|balance|pull(?:s)?\b|grip|single[- ]arm|dumbbell|db|kettlebell|kb)\b/i;

const num = (s: string | undefined) => (s ? Number(s) : null);

/** Reads one part's text. `kind` breaks ties (a strength part with "5x5" is a lift, a WOD with no format is For time). */
export function guessPart(body: string, kind: SmartKind = "wod"): Guess {
  const t = body.replace(/\u00a0/g, " ");
  const head = t.split("\n").slice(0, 3).join(" ");
  const why: string[] = [];
  let format: SmartFormat = "", cap: number | null = null, score: SmartScore = "none", lift: string | null = null, reps: number | null = null;

  const capM = t.match(/(\d{1,3})\s*(?:min(?:ute)?s?|')?\s*(?:time\s*)?cap\b|\bcap(?:ped)?\s*(?:of|at|:)?\s*(\d{1,3})/i) ?? t.match(/\btime\s*cap\s*:?\s*(\d{1,3})/i);
  const capMin = capM ? num(capM[1] ?? capM[2]) : null;

  let m: RegExpMatchArray | null;
  if ((m = head.match(/\bamrap\s*(?:in\s*)?(\d{1,3})?|(\d{1,3})\s*(?:min(?:ute)?s?|:00|')?\s*amrap\b/i))) {
    format = "amrap"; score = "rounds_reps"; cap = num(m[1] ?? m[2]); why.push("AMRAP");
    if (/\bmax\s+(?:reps|cal|calories)\b/i.test(t) && !/\brounds?\b/i.test(t)) { score = "reps"; format = "max_reps"; }
  } else if ((m = head.match(/\b(?:e(\d)?mom|every\s+(\d{1,2}(?::\d{2})?)\s*(?:min(?:ute)?s?)?)\s*(?:x\s*)?(\d{1,3})?|\b(\d{1,3})\s*(?:min(?:ute)?s?)?\s*e\d?mom\b/i))) {
    format = "emom"; score = "none"; why.push("EMOM");
    const every = m[1] ? Number(m[1]) : 1;
    const n = num(m[3] ?? m[4]);
    cap = n ? (m[4] ? n : n * every) : null;
  } else if (/\btabata\b/i.test(head)) {
    format = "tabata"; score = "reps"; why.push("Tabata");
    const r = t.match(/(\d{1,2})\s*(?:x\s*)?tabata|tabata\s*x\s*(\d{1,2})/i);
    cap = r ? Number(r[1] ?? r[2]) * 4 : 4;
  } else if (/\bfor\s+time\b|\bfor\s+completion\b|^\s*\d{1,3}(?:-\d{1,3}){2,}\b|\brounds?\s+for\s+time\b|\bchipper\b/im.test(t)) {
    format = "for_time"; score = "time"; cap = capMin; why.push("For time");
  } else if ((m = t.match(/\bmax\s+(?:reps|cal|calories|distance)\b/i))) {
    format = "max_reps"; score = "reps"; cap = capMin; why.push("Max reps");
  } else if ((m = head.match(/\b(\d{1,2})\s*(?:rounds?|sets?)\s*(?:of)?\s*:?\s*(?:\d{1,2}:\d{2}|\d{1,3}\s*(?:s|sec|seconds))\s*(?:on|work)\b|\b(?:\d{1,3}\s*(?:s|sec)|\d:\d{2})\s*on\s*[/,]?\s*(?:\d{1,3}\s*(?:s|sec)|\d:\d{2})\s*off\b/i))) {
    format = "intervals"; score = kind === "wod" || kind === "interval" ? "reps" : "none"; why.push("Intervals");
  }

  // Lifts: "Back squat 5x5", "5-5-5", "Build to a heavy single", "1RM"
  const liftHit = LIFT_WORDS.find(([re]) => re.test(head));
  const heavy = head.match(/\b(\d{1,2})\s*rm\b|\bheavy\s+(single|double|triple|(\d{1,2}))\b|\bbuild\s+to\s+(?:a\s+)?(?:heavy|max)\s*(single|double|triple|(\d{1,2}))?/i);
  const setsReps = head.match(/\b(\d{1,2})\s*[x×]\s*(\d{1,2})\b|\b(\d{1,2})(?:-\1){2,}\b/);
  const word = (w?: string) => ({ single: 1, double: 2, triple: 3 } as Record<string, number>)[(w ?? "").toLowerCase()] ?? (w ? Number(w) || null : null);
  if (!format && (kind === "strength" || heavy || (setsReps && liftHit))) {
    if (setsReps || heavy || kind === "strength") { format = "sets_reps"; why.push("Sets x reps"); }
    if (liftHit && !NOT_A_MAX.test(head.replace(liftHit[0].exec(head)?.[0] ?? "", ""))) {
      if (heavy) {
        score = "load"; lift = liftHit[1];
        reps = num(heavy[1]) ?? word(heavy[2]) ?? word(heavy[4]) ?? 1;
        why.push(`${reps}RM`);
      } else if (kind === "strength") {
        // working sets at one weight: score the heaviest set, but don't make it a PR lift unless it's a max
        score = "load"; lift = null;
      }
    } else if (kind === "strength") score = "load";
  }
  if (!format && (kind === "wod")) { format = "for_time"; score = "time"; cap = capMin; why.push("For time (no format written)"); }
  if (["warmup", "cooldown", "accessory", "skill", "gymnastics"].includes(kind) && format !== "sets_reps") {
    // practice parts aren't scored unless the coach says so
    if (!format || format === "emom" || format === "intervals") score = "none";
    if (!format && (kind === "skill" || kind === "gymnastics")) format = "practice";
  }
  return { format, cap_min: cap ?? (format === "for_time" || format === "max_reps" ? capMin : cap), score, lift, reps, why };
}

/** Headings people use, mapped to part kinds. */
const HEADINGS: [RegExp, SmartKind][] = [
  [/^(?:general\s+|specific\s+|class\s+)?warm[\s-]?up|^prep\b|^primer\b|^mobility\b/i, "warmup"],
  [/^cool[\s-]?down|^recovery\b|^stretch/i, "cooldown"],
  [/^strength\b|^lift(?:ing)?\b|^weightlifting\b|^barbell\b|^heavy\b/i, "strength"],
  [/^skill\b|^technique\b|^practice\b/i, "skill"],
  [/^gymnastics?\b/i, "gymnastics"],
  [/^accessor(?:y|ies)\b|^bodybuilding\b|^finisher\b|^core\b|^extra\b/i, "accessory"],
  [/^intervals?\b|^conditioning\b|^engine\b/i, "interval"],
  [/^(?:wod|metcon|workout|conditioning|the\s+workout|main\s+event|partner\s+wod|team\s+wod)\b/i, "wod"],
];

/** Is this line a part heading ("Warm-up:", "B) Strength", "METCON")? Returns the kind and any text after the colon. */
export function headingOf(line: string): { kind: SmartKind; title: string; rest: string } | null {
  const raw = line.trim().replace(/^[#*\-•\s]+/, "").replace(/[*_]+$/g, "");
  const lettered = raw.match(/^([A-H])[).:\]]\s*(.*)$/);
  const body = lettered ? lettered[2] : raw;
  const [name, ...after] = body.split(/:\s*/);
  const rest = after.join(": ").trim();
  for (const [re, kind] of HEADINGS) {
    if (re.test(name.trim()) && name.trim().length <= 40) return { kind, title: "", rest };
  }
  if (lettered) {
    // "A) Back squat 5x5" -> strength-ish; "B) 12 min AMRAP" -> wod
    const g = guessPart(body, "wod");
    const k: SmartKind = g.format === "sets_reps" || LIFT_WORDS.some(([re]) => re.test(body)) && !g.format ? "strength" : g.format ? "wod" : "other";
    return { kind: k === "other" ? "wod" : k, title: "", rest: body };
  }
  return null;
}

export type SmartPart = { kind: SmartKind; title: string; body: string } & Guess;

/** Splits a pasted whole workout into parts by its headings. Text before any heading becomes one part guessed from its words. */
export function splitWorkout(text: string): SmartPart[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const parts: { kind: SmartKind; title: string; lines: string[] }[] = [];
  for (const line of lines) {
    let h = line.trim() ? headingOf(line) : null;
    // two headings in a row ("Cool down" then "Stretch"): the second line is the content
    const last = parts[parts.length - 1];
    if (h && last && !last.lines.some((l) => l.trim()) && !/[:)]/.test(line)) h = null;
    if (h) { parts.push({ kind: h.kind, title: h.title, lines: h.rest ? [h.rest] : [] }); continue; }
    if (!parts.length) parts.push({ kind: "wod", title: "", lines: [] });
    parts[parts.length - 1].lines.push(line.replace(/\s+$/, ""));
  }
  return parts
    .map((p) => ({ ...p, body: p.lines.join("\n").replace(/^\n+|\n+$/g, "").replace(/\n{3,}/g, "\n\n") }))
    .filter((p) => p.body.trim())
    .map((p) => {
      // a part with no heading is guessed from its words
      const kind = p.kind;
      return { kind, title: p.title, body: p.body, ...guessPart(p.body, kind) };
    });
}

/** Classic benchmark workouts (public, widely published). One tap fills the part, its scoring and the benchmark name. */
export const BENCHMARKS: { name: string; group: "Girls" | "Heroes" | "Open & other"; body: string; format: SmartFormat; score: SmartScore; cap_min?: number }[] = [
  { name: "Fran", group: "Girls", body: "21-15-9\nThrusters (95/65 lb)\nPull-ups", format: "for_time", score: "time", cap_min: 10 },
  { name: "Grace", group: "Girls", body: "30 clean & jerks (135/95 lb)", format: "for_time", score: "time", cap_min: 10 },
  { name: "Isabel", group: "Girls", body: "30 snatches (135/95 lb)", format: "for_time", score: "time", cap_min: 10 },
  { name: "Helen", group: "Girls", body: "3 rounds:\n400 m run\n21 kettlebell swings (53/35 lb)\n12 pull-ups", format: "for_time", score: "time", cap_min: 15 },
  { name: "Diane", group: "Girls", body: "21-15-9\nDeadlifts (225/155 lb)\nHandstand push-ups", format: "for_time", score: "time", cap_min: 12 },
  { name: "Elizabeth", group: "Girls", body: "21-15-9\nCleans (135/95 lb)\nRing dips", format: "for_time", score: "time", cap_min: 12 },
  { name: "Karen", group: "Girls", body: "150 wall-ball shots (20/14 lb)", format: "for_time", score: "time", cap_min: 15 },
  { name: "Annie", group: "Girls", body: "50-40-30-20-10\nDouble-unders\nSit-ups", format: "for_time", score: "time", cap_min: 15 },
  { name: "Jackie", group: "Girls", body: "1,000 m row\n50 thrusters (45/35 lb)\n30 pull-ups", format: "for_time", score: "time", cap_min: 15 },
  { name: "Cindy", group: "Girls", body: "AMRAP 20\n5 pull-ups\n10 push-ups\n15 air squats", format: "amrap", score: "rounds_reps", cap_min: 20 },
  { name: "Mary", group: "Girls", body: "AMRAP 20\n5 handstand push-ups\n10 pistols (alternating)\n15 pull-ups", format: "amrap", score: "rounds_reps", cap_min: 20 },
  { name: "Nancy", group: "Girls", body: "5 rounds:\n400 m run\n15 overhead squats (95/65 lb)", format: "for_time", score: "time", cap_min: 25 },
  { name: "Kelly", group: "Girls", body: "5 rounds:\n400 m run\n30 box jumps (24/20 in)\n30 wall-ball shots (20/14 lb)", format: "for_time", score: "time", cap_min: 40 },
  { name: "Murph", group: "Heroes", body: "1 mile run\n100 pull-ups\n200 push-ups\n300 air squats\n1 mile run\n(Partition the pull-ups, push-ups and squats as needed. Rx wears a 20/14 lb vest.)", format: "for_time", score: "time", cap_min: 75 },
  { name: "DT", group: "Heroes", body: "5 rounds:\n12 deadlifts (155/105 lb)\n9 hang power cleans\n6 push jerks", format: "for_time", score: "time", cap_min: 15 },
  { name: "JT", group: "Heroes", body: "21-15-9\nHandstand push-ups\nRing dips\nPush-ups", format: "for_time", score: "time", cap_min: 20 },
  { name: "Michael", group: "Heroes", body: "3 rounds:\n800 m run\n50 back extensions\n50 sit-ups", format: "for_time", score: "time", cap_min: 45 },
  { name: "Filthy Fifty", group: "Open & other", body: "50 box jumps (24/20 in)\n50 jumping pull-ups\n50 kettlebell swings (35/26 lb)\n50 walking lunge steps\n50 knees-to-elbows\n50 push presses (45/35 lb)\n50 back extensions\n50 wall-ball shots (20/14 lb)\n50 burpees\n50 double-unders", format: "for_time", score: "time", cap_min: 40 },
  { name: "Fight Gone Bad", group: "Open & other", body: "3 rounds, 1 minute at each station, 1 minute rest:\nWall-ball shots (20/14 lb)\nSumo deadlift high pulls (75/55 lb)\nBox jumps (20 in)\nPush presses (75/55 lb)\nRow (calories)", format: "intervals", score: "reps", cap_min: 17 },
  { name: "Foundations 7-min", group: "Open & other", body: "AMRAP 7\n5 air squats\n5 push-ups\n5 sit-ups", format: "amrap", score: "rounds_reps", cap_min: 7 },
];

/** Movement words to watch for repeats ("when did we last...?"), with the lifts first. */
export const WATCH_MOVES: { key: string; label: string; re: RegExp }[] = [
  ...LIFT_WORDS.map(([re, key]) => ({ key, label: key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()).replace("Clean and jerk", "Clean & jerk"), re })),
  { key: "thruster", label: "Thrusters", re: /\bthrusters?\b/i },
  { key: "wall_ball", label: "Wall balls", re: /\bwall[\s-]?balls?\b/i },
  { key: "pull_up", label: "Pull-ups", re: /\bpull[\s-]?ups?\b/i },
  { key: "muscle_up", label: "Muscle-ups", re: /\bmuscle[\s-]?ups?\b/i },
  { key: "hspu", label: "Handstand push-ups", re: /\bhandstand\s+push[\s-]?ups?\b|\bhspu\b/i },
  { key: "toes_to_bar", label: "Toes-to-bar", re: /\btoes[\s-]?to[\s-]?bar\b|\bt2b\b/i },
  { key: "double_under", label: "Double-unders", re: /\bdouble[\s-]?unders?\b|\bdus?\b/i },
  { key: "burpee", label: "Burpees", re: /\bburpees?\b/i },
  { key: "box_jump", label: "Box jumps", re: /\bbox\s+jumps?\b/i },
  { key: "kb_swing", label: "Kettlebell swings", re: /\b(?:kettlebell|kb)\s+swings?\b/i },
  { key: "row", label: "Row", re: /\brow(?:ing)?\b(?!\s*(?:s\b))/i },
  { key: "run", label: "Run", re: /\b\d+\s*m\s+run\b|\brun\b/i },
  { key: "bike", label: "Bike", re: /\bbike\b|\bassault\b|\becho\b/i },
];

/** Which watched movements a workout part mentions. */
export function movesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of WATCH_MOVES) {
    if (m.re.test(text) && !out.includes(m.key)) {
      // "power clean" shouldn't also count as "clean"
      if (m.key === "clean" && /\bpower\s+clean|clean\s*(?:&|and)\s*jerk/i.test(text) && !/(?<!power\s)(?<!hang\s)\bclean(?:s)?\b(?!\s*(?:&|and))/i.test(text)) continue;
      if (m.key === "snatch" && /\bpower\s+snatch/i.test(text) && !/(?<!power\s)\bsnatch(?:es)?\b/i.test(text)) continue;
      out.push(m.key);
    }
  }
  return out;
}

/** Rough modality of a part: W(eightlifting), G(ymnastics), M(onostructural). Used for the week balance strip. */
export function modalities(text: string): ("W" | "G" | "M")[] {
  const s = new Set<"W" | "G" | "M">();
  if (/\b(squat|deadlift|clean|snatch|jerk|press|thruster|kettlebell|kb|dumbbell|db|wall[\s-]?ball|barbell|lunge|swing)s?\b/i.test(text)) s.add("W");
  if (/\b(pull[\s-]?ups?|push[\s-]?ups?|muscle[\s-]?ups?|toes[\s-]?to[\s-]?bar|handstand|hspu|dips?|sit[\s-]?ups?|burpees?|pistols?|box\s+jumps?|air\s+squats?|rope\s+climbs?|ring\s+rows?)\b/i.test(text)) s.add("G");
  if (/\b(run|row|bike|ski|swim|double[\s-]?unders?|single[\s-]?unders?|jump\s+rope|cal(?:orie)?s?)\b/i.test(text)) s.add("M");
  return [...s];
}
