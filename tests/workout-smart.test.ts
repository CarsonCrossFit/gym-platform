import { test } from "node:test";
import assert from "node:assert/strict";
import { guessPart, splitWorkout, movesIn, modalities, BENCHMARKS } from "../src/lib/workout-smart.ts";

test("formats and minutes from the first lines", () => {
  let g = guessPart("AMRAP 12\n10 wall balls\n10 box jumps", "wod");
  assert.equal(g.format, "amrap"); assert.equal(g.score, "rounds_reps"); assert.equal(g.cap_min, 12);
  g = guessPart("20 min AMRAP:\n5 pull-ups", "wod"); assert.equal(g.format, "amrap"); assert.equal(g.cap_min, 20);
  g = guessPart("EMOM 10\n3 power cleans", "wod"); assert.equal(g.format, "emom"); assert.equal(g.cap_min, 10); assert.equal(g.score, "none");
  g = guessPart("E2MOM x 5\n2 snatches", "strength"); assert.equal(g.format, "emom"); assert.equal(g.cap_min, 10);
  g = guessPart("For time:\n21-15-9 thrusters, pull-ups\n12 min cap", "wod"); assert.equal(g.format, "for_time"); assert.equal(g.score, "time"); assert.equal(g.cap_min, 12);
  g = guessPart("21-15-9\nThrusters\nPull-ups\nTime cap: 10", "wod"); assert.equal(g.format, "for_time"); assert.equal(g.cap_min, 10);
  g = guessPart("Tabata x4: burpees, swings", "wod"); assert.equal(g.format, "tabata"); assert.equal(g.cap_min, 16);
});
test("lifts: maxes become PR lifts, working sets don't", () => {
  let g = guessPart("Back squat\nBuild to a heavy 5", "strength"); assert.equal(g.score, "load"); assert.equal(g.lift, "back_squat"); assert.equal(g.reps, 5);
  g = guessPart("Snatch: build to a heavy single in 15 min", "strength"); assert.equal(g.lift, "snatch"); assert.equal(g.reps, 1);
  g = guessPart("Deadlift 3RM", "strength"); assert.equal(g.lift, "deadlift"); assert.equal(g.reps, 3);
  g = guessPart("Power clean: heavy double", "strength"); assert.equal(g.lift, "power_clean"); assert.equal(g.reps, 2);
  g = guessPart("Front squat 5x3 at 75%", "strength"); assert.equal(g.format, "sets_reps"); assert.equal(g.score, "load"); assert.equal(g.lift, null);
  g = guessPart("Romanian deadlift: build to a heavy 8", "strength"); assert.equal(g.lift, null);
});
test("practice parts aren't scored", () => {
  assert.equal(guessPart("400 m run\nPVC pass-throughs", "warmup").score, "none");
  assert.equal(guessPart("EMOM 8: 5 strict pull-ups", "gymnastics").score, "none");
});
test("splits a pasted workout by its headings", () => {
  const p = splitWorkout("Warm-up:\n400 m run\n2 rounds: 10 air squats\n\nStrength\nBack squat: build to a heavy 3\n\nMetcon: AMRAP 12\n10 wall balls\n10 box jumps\n\nCool down\nStretch");
  assert.deepEqual(p.map((x) => x.kind), ["warmup", "strength", "wod", "cooldown"]);
  assert.equal(p[1].lift, "back_squat"); assert.equal(p[1].reps, 3);
  assert.equal(p[2].format, "amrap"); assert.equal(p[2].cap_min, 12);
  assert.ok(p[2].body.startsWith("AMRAP 12"));
  const q = splitWorkout("A) Front squat 5x3\nB) For time: 50 burpees");
  assert.deepEqual(q.map((x) => x.kind), ["strength", "wod"]);
  assert.equal(splitWorkout("21-15-9 thrusters").length, 1);
});
test("movements and balance", () => {
  assert.deepEqual(movesIn("Power clean 5x2 then 21-15-9 thrusters, pull-ups").sort(), ["power_clean", "pull_up", "thruster"].sort());
  assert.deepEqual(modalities("400 m run, 21 KB swings, 12 pull-ups").sort(), ["G", "M", "W"]);
  assert.ok(BENCHMARKS.find((b) => b.name === "Cindy")?.score === "rounds_reps");
});
