import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Booking rules live in the database (plan limits, waitlist promotion, late cancel, no-show,
// pack credits, waiver + Foundations gates, QR check-in, no double-booked sauna slots).
// Set BOOKING_TEST_DB to a Postgres database with the migrations applied to run them.
const db = process.env.BOOKING_TEST_DB;
test("booking rules (database)", { skip: !db && "set BOOKING_TEST_DB to run" }, () => {
  const file = fileURLToPath(new URL("./db/booking.sql", import.meta.url));
  const out = execFileSync("psql", ["-d", db!, "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  void out;
});
