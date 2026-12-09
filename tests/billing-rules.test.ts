import { test } from "node:test";
import assert from "node:assert/strict";
import { dueDunningSteps, checkFreeze, addDays, nextBillDate, personStatusFrom, saveOfferFor, isRecurring } from "../src/lib/billing-rules.ts";

const rules = { dunning_lock_day: 10, dunning_cancel_day: 21 };

test("dunning: day 0 sends the first notice only", () => {
  assert.deepEqual(dueDunningSteps(0, 0, rules).map((s) => s.step), [1]);
});
test("dunning: day 3 reminder, then nothing again the same day", () => {
  assert.deepEqual(dueDunningSteps(3, 1, rules).map((s) => s.step), [2]);
  assert.deepEqual(dueDunningSteps(3, 2, rules), []);
});
test("dunning: day 7 adds the front desk call task", () => {
  const s = dueDunningSteps(7, 2, rules);
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].actions, ["reminder", "desk_task"]);
});
test("dunning: booking locks on day 10, not day 9", () => {
  assert.equal(dueDunningSteps(9, 3, rules).length, 0);
  assert.deepEqual(dueDunningSteps(10, 3, rules)[0].actions, ["lock_booking"]);
});
test("dunning: cancel on the configured day", () => {
  assert.equal(dueDunningSteps(20, 4, rules).length, 0);
  assert.deepEqual(dueDunningSteps(21, 4, rules)[0].actions, ["cancel"]);
  assert.deepEqual(dueDunningSteps(14, 4, { dunning_lock_day: 5, dunning_cancel_day: 14 })[0].actions, ["cancel"]);
});
test("dunning: a late daily run catches up on every missed step in order", () => {
  assert.deepEqual(dueDunningSteps(12, 0, rules).map((s) => s.step), [1, 2, 3, 4]);
});

test("freeze: within limits passes", () => assert.deepEqual(checkFreeze(2, 0, { freeze_max_weeks: 8, freeze_max_per_year: 2 }), { ok: true }));
test("freeze: too long fails", () => assert.equal(checkFreeze(9, 0, { freeze_max_weeks: 8 }).ok, false));
test("freeze: third freeze in a year fails", () => assert.equal(checkFreeze(1, 2, { freeze_max_per_year: 2 }).ok, false));
test("freeze: staff override skips limits but not zero weeks", () => {
  assert.equal(checkFreeze(12, 5, {}, true).ok, true);
  assert.equal(checkFreeze(0, 0, {}, true).ok, false);
});

test("dates: add days across month end", () => assert.equal(addDays("2026-12-25", 14), "2027-01-08"));
test("dates: next bill by interval", () => {
  assert.equal(nextBillDate("2026-01-31", "week"), "2026-02-07");
  assert.equal(nextBillDate("2026-03-15", "month"), "2026-04-15");
  assert.equal(nextBillDate("2026-03-15", "year"), "2027-03-15");
  assert.equal(nextBillDate("2026-03-15", "once"), null);
});

test("person status: active wins, then past due, then frozen", () => {
  assert.equal(personStatusFrom(["cancelled", "active"], "cancelled"), "active");
  assert.equal(personStatusFrom(["frozen", "past_due"], "active"), "past_due");
  assert.equal(personStatusFrom(["frozen"], "active"), "frozen");
  assert.equal(personStatusFrom(["cancelled"], "active"), "cancelled");
  assert.equal(personStatusFrom(["pending"], "lead"), "lead");
});

test("cancel flow: one save offer matched to the reason", () => {
  assert.equal(saveOfferFor("Cost"), "downgrade");
  assert.equal(saveOfferFor("Injury or health"), "freeze");
});
test("plans: packs and drop-ins are not recurring", () => {
  assert.equal(isRecurring("once"), false);
  assert.equal(isRecurring("month"), true);
});
