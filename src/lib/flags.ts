import { ageFrom, daysAgo } from "./utils";

export type Flag = { label: string; tone: "red" | "yellow" | "blue" | "green" | "violet" | "gray" };

/** Coach-safe flags for a member: never includes dollar amounts. */
export function memberFlags(p: { status: string; risk: string; birthday: string | null; joined_on: string | null; injury_note: string | null }, waiver?: string): Flag[] {
  const f: Flag[] = [];
  if (p.joined_on && (daysAgo(p.joined_on) ?? 99) <= 30) f.push({ label: "New member", tone: "violet" });
  if (p.birthday) {
    const b = new Date(p.birthday + "T12:00:00Z");
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
    const diff = (next.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86400000;
    if (diff >= 0 && diff <= 7) f.push({ label: diff === 0 ? "Birthday today 🎂" : "Birthday this week", tone: "blue" });
    const age = ageFrom(p.birthday);
    if (age !== null && age < 18) f.push({ label: `Youth (${age})`, tone: "gray" });
  }
  if (p.injury_note) f.push({ label: "Injury note", tone: "yellow" });
  if (["active", "trial", "past_due"].includes(p.status)) {
    if (p.risk === "red") f.push({ label: "At risk", tone: "red" });
    else if (p.risk === "yellow") f.push({ label: "Slipping", tone: "yellow" });
  }
  if (p.status === "past_due") f.push({ label: "Payment issue", tone: "red" });
  if (waiver && waiver !== "current") f.push({ label: waiver === "outdated" ? "Waiver out of date" : "Waiver missing", tone: "yellow" });
  return f;
}
