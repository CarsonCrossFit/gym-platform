// Member stats: weekly streak, workout calendar, Rx rate. Pure so they can be unit tested.
// Own tiny date helpers (same as lib/time) so this file has no imports and the unit tests can load it directly.
const addDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekStart = (ymd: string) => addDays(ymd, 1 - (new Date(`${ymd}T12:00:00Z`).getUTCDay() || 7));

/** Weeks in a row (Mon–Sun) with at least one class. This week counts once it has a class; if not yet, the streak runs to last week. */
export function weekStreak(days: Set<string>, today: string) {
  const has = (wk: string) => Array.from({ length: 7 }, (_, i) => addDays(wk, i)).some((d) => days.has(d));
  let wk = weekStart(today);
  if (!has(wk)) wk = addDays(wk, -7);
  let n = 0;
  while (has(wk) && n < 520) { n++; wk = addDays(wk, -7); }
  return n;
}

/** Longest run of weeks with a class within the days given. */
export function longestWeekStreak(days: Set<string>) {
  if (!days.size) return 0;
  const weeks = [...new Set([...days].map(weekStart))].sort();
  let best = 1, run = 1;
  for (let i = 1; i < weeks.length; i++) {
    run = addDays(weeks[i - 1], 7) === weeks[i] ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

/** Grid of the last `weeks` weeks (columns), Monday first, with the number of classes each day. */
export function calendarGrid(counts: Map<string, number>, today: string, weeks = 16) {
  const start = addDays(weekStart(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const day = addDays(start, w * 7 + d);
    return { day, n: day > today ? -1 : counts.get(day) ?? 0 };
  }));
}

/** Share of scores logged at the gym's top level. */
export function rxRate(divisions: string[], top = "rx") {
  if (!divisions.length) return null;
  return Math.round((divisions.filter((d) => d === top).length / divisions.length) * 100);
}
