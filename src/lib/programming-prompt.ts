// What Claude is asked to do with a programming PDF, shared by the two ways in:
//   1. Upload: the app sends the PDF to Claude through the API (needs ANTHROPIC_API_KEY).
//   2. Paste: the coach drops the PDF into their own Claude chat with a copied prompt, then pastes
//      Claude's JSON answer back here. Free with any Claude plan, no API key.
// Pure (no server imports), so the import card can build the prompt in the browser.
import { z } from "zod";
import { SECTION_KINDS, SCORE_TYPES, LIFTS, FORMATS, DEFAULT_LEVELS, activeLevels, type Level } from "./workouts";
import { addDays } from "./time";

const KIND_KEYS = SECTION_KINDS.map((k) => k.key);
const SCORE_KEYS = SCORE_TYPES.map((k) => k.key);
const LIFT_KEYS = LIFTS.map((l) => l.key);
const FORMAT_KEYS = FORMATS.map((f) => f.key).filter(Boolean) as string[];

/** The levels part of the instructions: what this gym calls its levels and where each version goes. */
function levelsLine(levels: Level[]) {
  const act = activeLevels(levels);
  const q = (l: Level) => `"${l.name}"`;
  if (act.length < 2) {
    return `- versions: this gym uses one level${act[0] ? ` (${q(act[0])})` : ""}. Put the top version (Rx / Advanced) in body and leave versions empty.`;
  }
  return `- versions: this gym has ${act.length} levels, top first: ${act.map(q).join(", ")}. When the PDF writes out separate versions of a part for different levels (for example Mayhem's Freedom / Independence / Liberty, or Rx / Intermediate / Beginner), put the top version in body and each other version in versions as { "level": one of ${act.slice(1).map(q).join(", ")}, "body": the full version written the same way as body }. Match the PDF's versions to these levels from the top down. Leave out a level whose version is identical to the one above it. If the PDF has only one version, versions is empty.`;
}

export function programmingInstructions(weekStart: string, names: Level[] = DEFAULT_LEVELS) {
  const top = activeLevels(names)[0]?.name ?? "Rx";
  return `You turn a gym's programming PDF into structured daily workouts for its member app.
The week starts Monday ${weekStart}. When the PDF names weekdays without dates, map Monday to ${weekStart}, Tuesday to ${addDays(weekStart, 1)}, and so on through Sunday ${addDays(weekStart, 6)}. When it has real dates, use them.
For each training day, split the day into parts in order, each with a kind: ${KIND_KEYS.join(", ")}.
- body: the workout as members should read it, one movement or instruction per line, keeping reps, loads (e.g. 95/65 lb), distances and time domains exactly as written. This is the gym's top level, "${top}".
${levelsLine(names)}
- score: how members log it. "time" for For Time, "rounds_reps" for AMRAPs, "load" for heavy sets or finding a max, "reps" for max reps, "none" for warm-ups, cool-downs, accessory and skill work.
- lift and reps: only for a "load" part that builds to a heavy single lift, e.g. back_squat with reps 5 for "build to a heavy 5". Otherwise lift "" and reps 0.
- format: how the part is run: ${FORMAT_KEYS.join(", ")}, or "" if none fits.
- cap_min: the minutes for the format (the time cap for For Time, the length of an AMRAP or EMOM), else 0.
- scaling: short scaling or substitution notes that are not a full separate version (e.g. "Sub ring rows for pull-ups"). Empty if none or if the versions are already in versions.
- title: short heading for the part (e.g. the workout's name), or empty.
Put stimulus, intent, coaching cues, timing plans and setup notes in coach_notes, not in the member-facing parts.
Leave out ads, cover pages and anything that is not a day's workout. Do not invent workouts that are not in the PDF.`;
}

/** The prompt a coach copies into their own Claude chat, together with the PDF. */
export function pastePrompt(weekStart: string, names: Level[] = DEFAULT_LEVELS) {
  return `I've attached our gym's programming PDF. ${programmingInstructions(weekStart, names)}

Allowed values:
- kind: ${KIND_KEYS.join(", ")}
- score: ${SCORE_KEYS.join(", ")}
- lift: "" or one of ${LIFT_KEYS.join(", ")}
- format: "" or one of ${FORMAT_KEYS.join(", ")}

Reply with ONLY the JSON below, filled in, in a single code block in your reply (not a file or artifact), with no other text:
{
  "days": [
    {
      "date": "YYYY-MM-DD",
      "title": "",
      "benchmark": "named benchmark like Fran or Grace, else empty",
      "sections": [
        { "kind": "wod", "title": "", "body": "line 1\\nline 2", "versions": [], "score": "time", "format": "for_time", "lift": "", "reps": 0, "cap_min": 0, "scaling": "" }
      ],
      "coach_notes": ""
    }
  ],
  "skipped": "anything left out, in one short sentence, else empty"
}`;
}

// The upload path gets exactly this shape from the API (structured output).
export const PlanSection = z.object({
  kind: z.enum(KIND_KEYS as [string, ...string[]]),
  title: z.string(),
  body: z.string(),
  score: z.enum(SCORE_KEYS as [string, ...string[]]),
  lift: z.enum(["", ...LIFT_KEYS] as [string, ...string[]]),
  reps: z.number().int(),
  format: z.enum(["", ...FORMAT_KEYS] as [string, ...string[]]),
  cap_min: z.number().int(),
  scaling: z.string(),
  versions: z.array(z.object({
    level: z.string().describe("One of the gym's level names below the top one, exactly as written in the instructions"),
    body: z.string().describe("That level's full version of this part"),
  })).describe("Other levels' versions of this part, else empty"),
});
export const Plan = z.object({
  days: z.array(z.object({
    date: z.string().describe("YYYY-MM-DD"),
    title: z.string(),
    benchmark: z.string().describe("Named benchmark workout like Fran or Grace, else empty"),
    sections: z.array(PlanSection),
    coach_notes: z.string().describe("Coach-only notes: intent, stimulus, timing, cues, setup. Empty if none."),
  })),
  skipped: z.string().describe("Anything in the PDF that was not a daily workout and was left out, in one short sentence. Empty if nothing."),
});
export type PlanT = z.infer<typeof Plan>;

// A chat answer is hand-copied, so read it forgivingly: fill gaps with defaults and fold unknown
// values into safe ones instead of rejecting the whole week.
const str = z.preprocess((v) => (v === null || v === undefined ? "" : Array.isArray(v) ? v.join("\n") : String(v)), z.string());
const int = z.preprocess((v) => { const n = Math.round(Number(String(v ?? 0).replace(/[^0-9.]/g, ""))); return Number.isFinite(n) ? n : 0; }, z.number().int());
const pick = (keys: string[], fallback: string) => z.preprocess((v) => { const s = String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"); return keys.includes(s) ? s : fallback; }, z.string());
const LooseSection = z.object({
  kind: pick(KIND_KEYS, "other"), title: str, body: str, score: pick(SCORE_KEYS, "none"),
  lift: pick(LIFT_KEYS, ""), reps: int, cap_min: int, scaling: str, format: pick(FORMAT_KEYS, ""),
  versions: z.array(z.object({ level: str, body: str })).catch([]).default([]),
  // answers copied from the older prompt (before levels were flexible)
  scaled: str.optional(), foundations: str.optional(),
});
const LoosePlan = z.object({
  days: z.array(z.object({ date: str, title: str, benchmark: str, sections: z.array(LooseSection).catch([]), coach_notes: str })),
  skipped: str,
});

/** Reads what a coach pasted from their Claude chat. Accepts code fences and stray text around the JSON. */
export function parsePastedPlan(text: string): { plan: PlanT } | { error: string } {
  const t = (text ?? "").trim();
  if (!t) return { error: "Paste Claude's answer first." };
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { error: "That doesn't look like Claude's answer. Copy the whole code block Claude replied with (use its Copy button) and paste it here." };
  let raw: unknown;
  try {
    raw = JSON.parse(t.slice(a, b + 1).replace(/[“”]/g, '"'));
  } catch {
    return { error: "Part of Claude's answer is missing or got changed. Copy the whole code block again with Claude's Copy button. If Claude stopped part way, ask it to \"continue\" and paste the full answer." };
  }
  const r = LoosePlan.safeParse(raw);
  if (!r.success) return { error: "Claude's answer isn't in the expected layout. Start a new chat, attach the PDF and paste the prompt again." };
  const plan = r.data as PlanT;
  plan.days = plan.days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date.trim()) && d.sections.length).map((d) => ({ ...d, date: d.date.trim() }));
  if (!plan.days.length) return { error: "No dated workouts in that answer. Check Claude read the right PDF." };
  return { plan };
}
