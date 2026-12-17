import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Booking + CRM rules live in the database (plan limits, waitlists, late cancel, no-show, pack credits,
// waiver + Foundations gates, QR check-in, sauna slots; lead capture, de-duplication, intro reminders,
// intro no-shows, offers, referral rewards, lifecycle stages).
// Set BOOKING_TEST_DB to a Postgres database with the migrations applied to run them.
const db = process.env.BOOKING_TEST_DB;
// Every tests/db/*.sql file runs (booking first, the rest in name order), so a new file is picked up on its own.
const dir = fileURLToPath(new URL("./db/", import.meta.url));
const names = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, -4))
  .sort((a, b) => (a === "booking" ? -1 : b === "booking" ? 1 : a.localeCompare(b)));
for (const name of names) {
  test(`${name} rules (database)`, { skip: !db && "set BOOKING_TEST_DB to run" }, () => {
    const file = dir + name + ".sql";
    execFileSync("psql", ["-d", db!, "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  });
}
