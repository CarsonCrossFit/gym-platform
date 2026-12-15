// Splits pasted programming that covers several days ("Monday ... Tuesday ...") into one chunk per day.
// No imports from other src files: the unit tests load this file directly.

const DOW = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** YYYY-MM-DD + n days (UTC math, no time zones involved). */
function plus(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Monday ... 6 = Sunday */
function dow(ymd: string) {
  return (new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export type DayChunk = { day: string; heading: string; text: string; title?: string };

/**
 * Is this line a day heading ("Monday", "MONDAY 12/14", "Mon, Dec 14", "**Tuesday:**", "Saturday - Partner WOD")?
 * Returns the weekday (0 = Monday), the month and day when written, and any words after a dash or colon
 * (they stay as the day's first line). "Monday's strength..." is not a heading.
 */
export function dayHeading(line: string): { dow: number; month?: number; date?: number; rest?: string } | null {
  const raw = line.trim().replace(/^[#*_\-•>\s]+/, "").replace(/[*_\s]+$/, "");
  if (!raw || raw.length > 60) return null;
  const m = raw.match(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?(.*)$/i);
  if (!m) return null;
  const word = raw.slice(0, raw.length - m[2].length).replace(/\.$/, "").toLowerCase();
  const full = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const i = DOW.indexOf(m[1].toLowerCase() as (typeof DOW)[number]);
  // "Mon", "Tues", "Thurs", "Wednesday"... but not "Monster" or "Sunrise"
  if (!(full[i] === word || (word.length <= 5 && full[i].startsWith(word)))) return null;
  let r = m[2].replace(/[*_]+/g, "").trim();
  if (!r) return { dow: i };
  const SEP = /^[,:.\-–—|(]/;
  const startsSep = SEP.test(r);
  r = r.replace(/^[,:.\-–—|(\s]+/, "");
  let month: number | undefined, date: number | undefined;
  const named = r.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*\d{4})?\)?/i);
  const num = r.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?\)?/);
  if (named && MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) >= 0) { month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1; date = Number(named[2]); r = r.slice(named[0].length).trim(); }
  else if (num) { month = Number(num[1]); date = Number(num[2]); r = r.slice(num[0].length).trim(); }
  else if (!startsSep) return null; // "Monday's", "Sunday funday"
  if (r && month && !SEP.test(r)) return null; // "Mon 12/14 something" without a dash: not a heading
  const rest = r.replace(/^[,:.\-–—|\s]+/, "").trim();
  return { dow: i, ...(month ? { month, date } : {}), ...(rest ? { rest } : {}) };
}

/**
 * Splits text into days by its day headings. `anchor` is the day the person pasted on: weekdays land in that
 * day's week (Mon-Sun) at or after the anchor's week; a written date ("12/16") wins over the weekday.
 * Text with fewer than two day headings is one day: the anchor.
 */
export function splitDays(text: string, anchor: string): DayChunk[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const marks: { at: number; h: NonNullable<ReturnType<typeof dayHeading>>; line: string }[] = [];
  lines.forEach((l, at) => { const h = dayHeading(l); if (h) marks.push({ at, h, line: l.trim() }); });
  const clean = (ls: string[]) => ls.join("\n").replace(/^\n+|\s+$/g, "").replace(/\n{3,}/g, "\n\n");
  if (marks.length < 2) return clean(lines).trim() ? [{ day: anchor, heading: "", text: clean(lines) }] : [];
  const monday = plus(anchor, -dow(anchor));
  const year = Number(anchor.slice(0, 4));
  const out: DayChunk[] = [];
  // anything above the first heading (a week title, notes) goes with the first day
  const lead = clean(lines.slice(0, marks[0].at));
  marks.forEach((mk, k) => {
    // words after the day ("Friday - Partner day") become the day's title
    const body = clean(lines.slice(mk.at + 1, k + 1 < marks.length ? marks[k + 1].at : lines.length));
    const title = mk.h.rest ? { title: mk.h.rest } : {};
    let day = plus(monday, mk.h.dow);
    if (mk.h.month && mk.h.date) {
      // the written date, in the year closest to the anchor
      const cands = [year - 1, year, year + 1].map((y) => `${y}-${String(mk.h.month).padStart(2, "0")}-${String(mk.h.date).padStart(2, "0")}`)
        .filter((d) => !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && plus(d, 0) === d);
      const near = cands.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(anchor)) - Math.abs(Date.parse(b) - Date.parse(anchor)))[0];
      if (near) day = near;
    } else if (k > 0 && day <= out[out.length - 1].day) {
      // weekdays only go forward: "Monday ... Sunday ... Monday" runs into the next week
      while (day <= out[out.length - 1].day) day = plus(day, 7);
    }
    const t = k === 0 && lead ? `${lead}\n\n${body}` : body;
    out.push({ day, heading: mk.line.replace(/^[#*_\-•>\s]+/, "").replace(/[*_\s]+$/, ""), text: t.trim() ? t : "", ...title });
  });
  // two headings for one day: join them
  const byDay = new Map<string, DayChunk>();
  for (const c of out) {
    const had = byDay.get(c.day);
    byDay.set(c.day, had ? { ...had, title: had.title ?? c.title, text: [had.text, c.text].filter(Boolean).join("\n\n") } : c);
  }
  return [...byDay.values()].filter((c) => c.text.trim()).sort((a, b) => a.day.localeCompare(b.day));
}
