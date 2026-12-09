// Time helpers that work in the gym's time zone (not the server's). Pure: no imports, easy to test.

export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** YYYY-MM-DD of an instant in a time zone. */
export function localDate(at: string | Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}
/** "6:00 AM" */
export function fmtTime(at: string | Date, tz: string) {
  return new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
}
/** "Tue, Dec 9" for an instant. */
export function fmtDay(at: string | Date, tz: string) {
  return new Date(at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz });
}
/** "Tue, Dec 9" for a YYYY-MM-DD date. */
export function fmtYmd(ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 1 = Monday ... 7 = Sunday */
export function isoDow(ymd: string) {
  const d = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}
export function weekStart(ymd: string) {
  return addDays(ymd, 1 - isoDow(ymd));
}
/** Minutes the zone is ahead of UTC at an instant (LA in winter = -480). */
export function tzOffsetMinutes(at: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}
/** The instant for a wall-clock time in a zone, e.g. ("2026-12-09", "06:00", "America/Los_Angeles"). */
export function zonedTime(ymd: string, hhmm: string, tz: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const [y, mo, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  let t = guess - tzOffsetMinutes(new Date(guess), tz) * 60000;
  t = guess - tzOffsetMinutes(new Date(t), tz) * 60000;   // second pass handles DST edges
  return new Date(t);
}

/** Turns "5, 6, 9am, 12, 4:30pm, 5:30 pm" into ["05:00","06:00","09:00","12:00","16:30","17:30"].
 *  Bare hours 1-4 and 12 without am/pm are read the way gyms write them: 12 = noon, 1-4 = afternoon. */
export function parseTimes(input: string): { times: string[]; bad: string[] } {
  const times: string[] = [], bad: string[] = [];
  for (const raw of input.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = raw.toLowerCase().replace(/\s+/g, "").match(/^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/);
    if (!m) { bad.push(raw); continue; }
    let h = +m[1]; const min = m[2] ? +m[2] : 0; const ap = m[3];
    if (h > 23 || min > 59) { bad.push(raw); continue; }
    if (ap?.startsWith("p") && h < 12) h += 12;
    else if (ap?.startsWith("a") && h === 12) h = 0;
    else if (!ap && h >= 1 && h <= 4) h += 12;
    const t = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    if (!times.includes(t)) times.push(t);
  }
  return { times: times.sort(), bad };
}
/** "17:30" -> "5:30 PM" */
export function hhmmLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** A calendar file for one event (Apple/Google/Outlook all open it). */
export function icsEvent(o: { uid: string; title: string; start: Date; end: Date; location?: string; description?: string }) {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GymOS//Schedule//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${o.uid}`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(o.start)}`, `DTEND:${f(o.end)}`,
    `SUMMARY:${esc(o.title)}`, ...(o.location ? [`LOCATION:${esc(o.location)}`] : []), ...(o.description ? [`DESCRIPTION:${esc(o.description)}`] : []),
    "BEGIN:VALARM", "TRIGGER:-PT60M", "ACTION:DISPLAY", `DESCRIPTION:${esc(o.title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

/** Spots-left label for a class card. */
export function spotsLabel(capacity: number, booked: number, waitlist: number) {
  const left = capacity - booked;
  if (left > 0) return left <= 3 ? `${left} spot${left === 1 ? "" : "s"} left` : `${left} open`;
  return waitlist > 0 ? `Full · ${waitlist} waiting` : "Full";
}
