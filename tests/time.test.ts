import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTimes, zonedTime, localDate, weekStart, isoDow, spotsLabel, icsEvent, hhmmLabel } from "../src/lib/time.ts";

test("parseTimes reads gym-style times", () => {
  assert.deepEqual(parseTimes("5, 6, 9am, 12, 4:30pm, 5:30 pm").times, ["05:00", "06:00", "09:00", "12:00", "16:30", "17:30"]);
  assert.deepEqual(parseTimes("1, 3:15").times, ["13:00", "15:15"]);       // bare 1-4 = afternoon
  assert.deepEqual(parseTimes("12am, 6:00a").times, ["00:00", "06:00"]);
  assert.deepEqual(parseTimes("6, 6").times, ["06:00"]);                   // no duplicates
  assert.deepEqual(parseTimes("noon, 25").bad, ["noon", "25"]);
});

test("zonedTime turns gym wall-clock time into the right instant (incl. DST)", () => {
  assert.equal(zonedTime("2026-12-09", "06:00", "America/Los_Angeles").toISOString(), "2026-12-09T14:00:00.000Z"); // PST
  assert.equal(zonedTime("2026-07-01", "06:00", "America/Los_Angeles").toISOString(), "2026-07-01T13:00:00.000Z"); // PDT
  assert.equal(zonedTime("2026-03-08", "05:00", "America/Los_Angeles").toISOString(), "2026-03-08T12:00:00.000Z"); // day DST starts
});

test("localDate and week math use the gym's time zone", () => {
  assert.equal(localDate("2026-12-10T05:30:00Z", "America/Los_Angeles"), "2026-12-09"); // 9:30 PM the night before
  assert.equal(weekStart("2026-12-13"), "2026-12-07"); // Sunday -> Monday
  assert.equal(isoDow("2026-12-07"), 1);
  assert.equal(hhmmLabel("17:30"), "5:30 PM");
});

test("spots label", () => {
  assert.equal(spotsLabel(16, 4, 0), "12 open");
  assert.equal(spotsLabel(16, 15, 0), "1 spot left");
  assert.equal(spotsLabel(16, 16, 2), "Full · 2 waiting");
});

test("calendar file has the event", () => {
  const ics = icsEvent({ uid: "x", title: "CrossFit, 6 AM", start: new Date("2026-12-09T14:00:00Z"), end: new Date("2026-12-09T15:00:00Z") });
  assert.match(ics, /DTSTART:20261209T140000Z/);
  assert.match(ics, /SUMMARY:CrossFit\\, 6 AM/);
});
