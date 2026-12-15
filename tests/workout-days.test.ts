import { test } from "node:test";
import assert from "node:assert/strict";
import { dayHeading, splitDays } from "../src/lib/workout-days.ts";

// 2026-12-14 is a Monday.
test("day headings: names, dates, words after a dash; not ordinary sentences", () => {
  assert.deepEqual(dayHeading("Monday"), { dow: 0 });
  assert.deepEqual(dayHeading("**TUESDAY:**"), { dow: 1 });
  assert.deepEqual(dayHeading("Wed 12/16"), { dow: 2, month: 12, date: 16 });
  assert.deepEqual(dayHeading("Thursday, December 17"), { dow: 3, month: 12, date: 17 });
  assert.deepEqual(dayHeading("# Fri - Heavy day"), { dow: 4, rest: "Heavy day" });
  assert.deepEqual(dayHeading("Saturday 12/19 - Partner WOD"), { dow: 5, month: 12, date: 19, rest: "Partner WOD" });
  assert.deepEqual(dayHeading("Thurs."), { dow: 3 });
  assert.equal(dayHeading("Monday's strength was heavy"), null);
  assert.equal(dayHeading("Sunday funday"), null);
  assert.equal(dayHeading("Monster walk 3x10"), null);
  assert.equal(dayHeading("Sunrise run"), null);
  assert.equal(dayHeading("Wednesday the workout is long and this line goes on and on and on past sixty letters"), null);
});

test("a week of text splits into days in the pasted week", () => {
  const text = "Week 51\n\nMonday\nWarm-up\n2 rounds\n\nWOD\nAMRAP 12\n\nTuesday:\nStrength\nBack squat 5x5\n\nThursday 12/17 - Partner day\nFran\n\nSunday - Rest day";
  const d = splitDays(text, "2026-12-16");
  assert.deepEqual(d.map((x) => x.day), ["2026-12-14", "2026-12-15", "2026-12-17"]); // a rest day with nothing under it is skipped
  assert.match(d[0].text, /^Week 51\n\nWarm-up/);
  assert.equal(d[1].text, "Strength\nBack squat 5x5");
  assert.equal(d[2].title, "Partner day");
  assert.equal(d[2].text, "Fran");
});

test("one day of text (or only one heading) stays on the day it was pasted on", () => {
  assert.deepEqual(splitDays("Warm-up\n400 m run\n\nWOD\nFran", "2026-12-18").map((x) => x.day), ["2026-12-18"]);
  assert.deepEqual(splitDays("Friday\nWOD\nFran", "2026-12-18").map((x) => x.day), ["2026-12-18"]);
  assert.deepEqual(splitDays("  \n ", "2026-12-18"), []);
});

test("weekdays run on into the next week, written dates win, empty days are skipped", () => {
  const d = splitDays("Saturday\nA\nSunday\nB\nMonday\nC\nTuesday\n\nWednesday 1/6\nE", "2026-12-26");
  assert.deepEqual(d.map((x) => x.day), ["2026-12-26", "2026-12-27", "2026-12-28", "2027-01-06"]);
});
