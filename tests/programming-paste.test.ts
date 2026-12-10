import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-resolve.mjs", import.meta.url));
const { parsePastedPlan, pastePrompt } = await import("../src/lib/programming-prompt.ts");

const good = {
  days: [{ date: "2026-12-14", title: "Monday", benchmark: "", coach_notes: "Keep it moving", sections: [
    { kind: "wod", title: "Chipper", body: "50 wall balls\n40 cal row", score: "time", lift: "", reps: 0, cap_min: 20, scaling: "Lighter ball" },
  ] }],
  skipped: "",
};

test("prompt is set for the chosen week and lists the allowed values", () => {
  const p = pastePrompt("2026-12-14");
  assert.match(p, /Monday 2026-12-14/);
  assert.match(p, /Sunday 2026-12-20/);
  assert.match(p, /back_squat/);
  assert.match(p, /rounds_reps/);
});

test("reads a clean answer", () => {
  const r = parsePastedPlan(JSON.stringify(good));
  assert.ok("plan" in r);
  assert.equal(r.plan.days[0].sections[0].cap_min, 20);
});

test("reads an answer wrapped in a code fence with chatter around it", () => {
  const r = parsePastedPlan("Here you go:\n```json\n" + JSON.stringify(good, null, 2) + "\n```\nLet me know!");
  assert.ok("plan" in r);
  assert.equal(r.plan.days.length, 1);
});

test("fills gaps and folds unknown values into safe ones", () => {
  const r = parsePastedPlan(JSON.stringify({ days: [{ date: " 2026-12-15 ", sections: [{ kind: "Metcon", body: ["5 rounds", "10 burpees"], score: "AMRAP", cap_min: "12 min" }, { kind: "strength", body: "Back squat 5x5", score: "load", lift: "back squat", reps: "5" }] }] }));
  assert.ok("plan" in r);
  const [d] = r.plan.days;
  assert.equal(d.date, "2026-12-15");
  assert.equal(d.title, "");
  assert.deepEqual([d.sections[0].kind, d.sections[0].score, d.sections[0].body, d.sections[0].cap_min], ["other", "none", "5 rounds\n10 burpees", 12]);
  assert.deepEqual([d.sections[1].lift, d.sections[1].reps], ["back_squat", 5]);
});

test("drops days without a date or parts; explains a cut-off or empty answer", () => {
  const r = parsePastedPlan(JSON.stringify({ days: [{ date: "Monday", sections: [good.days[0].sections[0]] }, { date: "2026-12-16", sections: [] }] }));
  assert.ok("error" in r && /No dated workouts/.test(r.error));
  const cut = parsePastedPlan(JSON.stringify(good).slice(0, 80) + "}");
  assert.ok("error" in cut && /missing|changed/.test(cut.error));
  assert.ok("error" in parsePastedPlan("   "));
  assert.ok("error" in parsePastedPlan("Sorry, I can't open that file."));
});
