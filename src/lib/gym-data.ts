import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { makeZip, toCsv } from "@/lib/zip";

// A gym's own data: everything it put in, as spreadsheets in one .zip, and (for the platform team) removal.

/** Columns never exported: sign-in links, unsubscribe/report links, kiosk codes and anything encrypted. */
export const SECRET_COLUMN = (c: string) => /(^|_)token$|_enc$|^auth$|secret|password|checkin_code/.test(c);

/** The same keys inside saved JSON (the change history keeps whole rows). */
export function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET_COLUMN(k)).map(([k, x]) => [k, scrub(x)]));
  return v;
}

// The files people look for first get plain names; the rest keep their table name.
const NICE: Record<string, string> = {
  gyms: "gym", gym_settings: "settings", people: "people", memberships: "memberships", plans: "membership_plans",
  payments: "payments", refunds: "refunds", invoices: "invoices", bookings: "bookings", check_ins: "check_ins",
  class_sessions: "classes", class_templates: "class_schedule", leads: "leads", activities: "messages_and_notes",
  workouts: "workouts", workout_scores: "workout_scores", lift_logs: "lifts", waiver_signatures: "waivers_signed",
  products: "products", orders: "store_orders", order_items: "store_order_items", time_entries: "staff_hours",
};

export async function buildGymExport(gymId: string, gymName: string) {
  const admin = supabaseAdmin();
  const { data: list, error } = await admin.rpc("gym_export_tables");
  if (error) throw new Error(error.message);
  const tables = ["gyms", ...((list ?? []) as string[])];
  const files: { name: string; data: string }[] = [];
  const counts: { file: string; rows: number }[] = [];
  for (const t of tables) {
    const { data, error: e } = await admin.rpc("gym_export_table", { p_gym: gymId, p_table: t });
    if (e) throw new Error(`${t}: ${e.message}`);
    const rows = ((data ?? []) as Record<string, unknown>[]).map((r) => scrub(r) as Record<string, unknown>);
    if (!rows.length) continue;
    const name = `${NICE[t] ?? t}.csv`;
    files.push({ name, data: toCsv(rows, SECRET_COLUMN).csv });
    counts.push({ file: name, rows: rows.length });
  }
  counts.sort((a, b) => a.file.localeCompare(b.file));
  const when = new Date();
  const readme = [
    `${gymName}: all your data`,
    `Downloaded ${when.toUTCString()}`,
    "",
    "Each .csv file opens in Excel, Numbers or Google Sheets. Every row has an id; other files point to it",
    "(for example person_id in bookings.csv is the id of a row in people.csv). Money is in cents (1999 = $19.99).",
    "Times are in UTC. Card numbers are never stored here: cards live in Stripe.",
    "Left out on purpose: saved passwords and keys for other services, sign-in links and check-in codes.",
    "",
    "Files:",
    ...counts.map((c) => `  ${c.file.padEnd(34)} ${c.rows} row${c.rows === 1 ? "" : "s"}`),
    "",
  ].join("\r\n");
  const zip = makeZip([{ name: "README.txt", data: readme }, ...files.sort((a, b) => a.name.localeCompare(b.name))], when);
  await admin.from("gym_accounts").update({ exported_at: when.toISOString() }).eq("gym_id", gymId);
  return { zip, counts };
}

/** Removes a cancelled gym and all its data. The database refuses the platform's own gym and live subscriptions. */
export async function deleteGym(gymId: string, actor: { id: string; email?: string | null }) {
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("platform_delete_gym", { p_gym: gymId, p_actor: actor.id, p_actor_email: actor.email ?? null });
  if (error) return { error: error.message };
  const out = data as { people: number; orphan_users: string[] };
  let users = 0;
  for (const u of out.orphan_users ?? []) {
    const { error: e } = await admin.auth.admin.deleteUser(u);
    if (!e) users++;
  }
  return { ok: true as const, people: out.people, users };
}
