import { test } from "node:test";
import assert from "node:assert/strict";
import { gymLevels, activeLevels, levelColumns, levelKeyFor, versionsToLevels, levelName, DEFAULT_LEVELS, type Section } from "../src/lib/workouts.ts";
import { rxRate } from "../src/lib/stats.ts";
import { divisionOf } from "../src/lib/history-import.ts";

const four = [{ key: "rx_plus", name: "Rx+" }, { key: "rx", name: "Rx" }, { key: "scaled", name: "Scaled" }, { key: "beginner", name: "Beginner" }];
const part = (x: Partial<Section>): Section => ({ kind: "wod", title: "", body: "21-15-9", score: "time", ...x });

test("gyms that never edited levels get the three defaults with their old names", () => {
  assert.deepEqual(gymLevels({}), DEFAULT_LEVELS);
  assert.deepEqual(gymLevels({ level_rx: "Advanced", level_scaled: "Intermediate", level_foundations: "Beginner" }).map((l) => l.name), ["Advanced", "Intermediate", "Beginner"]);
  assert.deepEqual(gymLevels({ levels: [{ key: "everyone", name: "Everyone" }] }), [{ key: "everyone", name: "Everyone" }]);
  // bad rows dropped; all-retired falls back to defaults
  assert.deepEqual(gymLevels({ levels: [{ key: "Bad Key", name: "x" }, { key: "ok", name: "" }, { key: "a", name: "A" }, { key: "a", name: "dupe" }] }), [{ key: "a", name: "A" }]);
  assert.deepEqual(gymLevels({ levels: [{ key: "a", name: "A", retired: true }] }), DEFAULT_LEVELS);
});

test("new level keys are safe and never reuse an old one", () => {
  assert.equal(levelKeyFor("Masters 40+", four), "masters_40");
  assert.equal(levelKeyFor("Scaled", four), "scaled_2");
  assert.equal(levelKeyFor("!!!", []), "level");
});

test("level columns follow the gym's order and keep retired levels that have text", () => {
  const lv = [...four, { key: "foundations", name: "Foundations", retired: true }];
  const cols = levelColumns(part({ main: "rx_plus", levels: { rx: "21-15-9 light", foundations: "old text" } }), lv);
  assert.deepEqual(cols.map((c) => c.key), ["rx_plus", "rx", "scaled", "beginner", "foundations"]);
  assert.equal(cols[0].text, "21-15-9");
  assert.equal(cols[2].text, "");
  // older workouts: body is Rx
  const old = levelColumns(part({ levels: { scaled: "lighter" } }), DEFAULT_LEVELS);
  assert.deepEqual(old.map((c) => [c.key, c.main]), [["rx", true], ["scaled", false], ["foundations", false]]);
  assert.equal(levelName(four, "gone_level"), "Gone level");
});

test("imported versions land on the gym's levels", () => {
  assert.deepEqual(versionsToLevels([{ level: "Scaled", body: "S" }, { level: "Beginner", body: "B" }], four), { scaled: "S", beginner: "B" });
  // unknown names fill from the top down; a copy of the top level is skipped
  assert.deepEqual(versionsToLevels([{ level: "Rx+", body: "top" }, { level: "Intermediate", body: "I" }, { level: "", body: "L" }], four), { rx: "I", scaled: "L" });
  // older answers: scaled / foundations
  assert.deepEqual(versionsToLevels([], DEFAULT_LEVELS, { scaled: "S", foundations: "F" }), { scaled: "S", foundations: "F" });
  assert.equal(versionsToLevels([{ level: "Scaled", body: "S" }], [{ key: "everyone", name: "Everyone" }]), null);
  // more versions than levels: extras are dropped
  assert.deepEqual(versionsToLevels([{ level: "a", body: "1" }, { level: "b", body: "2" }, { level: "c", body: "3" }], [{ key: "rx", name: "Rx" }, { key: "scaled", name: "Scaled" }]), { scaled: "1" });
  assert.equal(activeLevels([...four, { key: "x", name: "X", retired: true }]).length, 4);
});

test("top-level rate uses the gym's top level", () => {
  assert.equal(rxRate(["rx_plus", "rx", "rx", "scaled"], "rx_plus"), 25);
  assert.equal(rxRate(["rx", "scaled"]), 50);
});

test("history import matches the gym's own level names first", () => {
  assert.equal(divisionOf("Beginner", four), "beginner");
  assert.equal(divisionOf("rx+", four), "rx_plus");
  assert.equal(divisionOf("true", four), "rx_plus");
  assert.equal(divisionOf("Foundations", four), "beginner");
  assert.equal(divisionOf("Intermediate", four), "rx");
  assert.equal(divisionOf("Foundations"), "foundations");
});
