import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScore, cappedParts } from "../src/lib/workouts.ts";

const v = (raw: string) => { const r = parseScore("time", raw); if ("error" in r) throw new Error(r.error); return r; };

test("capped scores rank after every finish, more work first", () => {
  const finish = v("19:59"), a = v("cap4+12"), b = v("cap4+3"), c = v("cap0+80"), d = v("cap5");
  assert.ok(finish.value < d.value && d.value < a.value && a.value < b.value);
  assert.ok(c.value > b.value); // 80 reps without a round is less work than 4 rounds
  assert.equal(a.display, "Capped: 4 + 12");
  assert.equal(d.display, "Capped: 5 rounds");
  assert.equal(c.display, "Capped: 80 reps");
});
test("reads a capped score back for editing", () => {
  assert.deepEqual(cappedParts("Capped: 4 + 12"), { rounds: "4", reps: "12" });
  assert.deepEqual(cappedParts("Capped: 80 reps"), { rounds: "", reps: "80" });
  assert.equal(cappedParts("12:30"), null);
  assert.ok("error" in parseScore("time", "cap0+0"));
});
