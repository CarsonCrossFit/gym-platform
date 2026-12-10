import { test } from "node:test";
import assert from "node:assert/strict";
import { weekStreak, longestWeekStreak, calendarGrid, rxRate } from "../src/lib/stats.ts";
import { liftKey, repsOf, weightLb, divisionOf } from "../src/lib/history-import.ts";

// 2026-12-09 is a Wednesday; weeks start on Monday 2026-12-07.
const today = "2026-12-09";

test("week streak counts weeks in a row with a class", () => {
  assert.equal(weekStreak(new Set(), today), 0);
  assert.equal(weekStreak(new Set(["2026-12-08"]), today), 1);
  assert.equal(weekStreak(new Set(["2026-12-08", "2026-12-01", "2026-11-24"]), today), 3);
  // no class yet this week: the streak still runs through last week
  assert.equal(weekStreak(new Set(["2026-12-05", "2026-11-28"]), today), 2);
  // a gap week breaks it
  assert.equal(weekStreak(new Set(["2026-12-08", "2026-11-24"]), today), 1);
});

test("longest streak and calendar grid", () => {
  assert.equal(longestWeekStreak(new Set(["2026-10-05", "2026-10-12", "2026-10-19", "2026-11-30"])), 3);
  const grid = calendarGrid(new Map([["2026-12-08", 2]]), today, 4);
  assert.equal(grid.length, 4);
  assert.equal(grid[0][0].day, "2026-11-16");               // Monday, 3 weeks before this week
  assert.deepEqual(grid[3][1], { day: "2026-12-08", n: 2 });
  assert.equal(grid[3][3].n, -1);                            // tomorrow isn't counted
  assert.equal(rxRate([]), null);
  assert.equal(rxRate(["rx", "scaled", "rx", "foundations"]), 50);
});

test("history import reads lift names, reps, weights and Rx", () => {
  assert.equal(liftKey("Back Squat"), "back_squat");
  assert.equal(liftKey("Back squat (3RM)"), "back_squat");
  assert.equal(liftKey("1RM Clean & Jerk"), "clean_and_jerk");
  assert.equal(liftKey("C&J"), "clean_and_jerk");
  assert.equal(liftKey("Squat Clean"), "clean");
  assert.equal(liftKey("OHS"), "overhead_squat");
  assert.equal(liftKey("Turkish Get-Up"), "turkish_get_up");
  assert.equal(repsOf("3"), 3);
  assert.equal(repsOf("5RM"), 5);
  assert.equal(repsOf("", "Front squat 3RM"), 3);
  assert.equal(repsOf(undefined, "Deadlift"), 1);
  assert.equal(weightLb("225"), 225);
  assert.equal(weightLb("225 lbs"), 225);
  assert.equal(weightLb("1,005"), 1005);
  assert.equal(weightLb("60", "kg"), 132.3);
  assert.equal(weightLb("100kg"), 220.5);
  assert.equal(weightLb("4:12"), null);
  assert.equal(weightLb("45", "sec"), null);
  assert.equal(weightLb(""), null);
  assert.equal(divisionOf("true"), "rx");
  assert.equal(divisionOf("RX+"), "rx");
  assert.equal(divisionOf("false"), "scaled");
  assert.equal(divisionOf("Intermediate"), "scaled");
  assert.equal(divisionOf("Beginner"), "foundations");
  assert.equal(divisionOf(""), null);
});
