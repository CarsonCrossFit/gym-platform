import { test } from "node:test";
import assert from "node:assert/strict";
import { searchTerms, matchWorkout } from "../src/lib/workout-search.ts";

const secs = [
  { kind: "warmup", title: "", body: "Row 500 m\nPVC pass-throughs" },
  { kind: "strength", title: "", body: "Deadlift 5x5 at 80%\nRest 2:00" },
  { kind: "wod", title: "", body: "21-15-9\nThrusters 95/65\nPull-ups", levels: { scaled: "Ring rows", foundations: null } },
];

test("finds a movement and the lines that mention it", () => {
  const m = matchWorkout("Pull day", secs, searchTerms("deadlifts"));
  assert.equal(m.length, 1); assert.equal(m[0].index, 1); assert.deepEqual(m[0].lines, ["Deadlift 5x5 at 80%"]);
});
test("short forms and hyphens", () => {
  assert.equal(matchWorkout("", secs, searchTerms("DL"))[0].index, 1);
  assert.equal(matchWorkout("", secs, searchTerms("pull ups"))[0].index, 2);
  assert.equal(matchWorkout("", secs, searchTerms("thruster"))[0].index, 2);
});
test("every word must be in the same part; scaled versions count", () => {
  assert.equal(matchWorkout("", secs, searchTerms("deadlift thrusters")).length, 0);
  assert.equal(matchWorkout("", secs, searchTerms("ring rows"))[0].index, 2);
});
test("warm-ups, accessories and titles don't count", () => {
  const w = [{ kind: "warmup", title: "", body: "Snatch-grip deadlifts x5" }, { kind: "accessory", title: "", body: "Romanian deadlift 3x10" }, { kind: "wod", title: "", body: "Run 400 m" }];
  assert.equal(matchWorkout("Deadlift day", w, searchTerms("deadlift")).length, 0);
  assert.equal(matchWorkout("", secs, searchTerms("pvc")).length, 0);
  assert.equal(matchWorkout("", secs, searchTerms("")).length, 0);
});
