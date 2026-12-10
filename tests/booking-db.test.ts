import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Booking + CRM rules live in the database (plan limits, waitlists, late cancel, no-show, pack credits,
// waiver + Foundations gates, QR check-in, sauna slots; lead capture, de-duplication, intro reminders,
// intro no-shows, offers, referral rewards, lifecycle stages).
// Set BOOKING_TEST_DB to a Postgres database with the migrations applied to run them.
const db = process.env.BOOKING_TEST_DB;
for (const name of ["booking", "leads", "comms", "staff", "phase7", "xero", "golive", "fenyx", "community", "platform"]) {
  test(`${name} rules (database)`, { skip: !db && "set BOOKING_TEST_DB to run" }, () => {
    const file = fileURLToPath(new URL(`./db/${name}.sql`, import.meta.url));
    execFileSync("psql", ["-d", db!, "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  });
}
