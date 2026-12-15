// Field definitions for the Kilo (or any CSV) import wizard. Aliases are matched case-insensitively
// against the file's column headers to pre-fill the mapping.
export type ImportKind = "members" | "memberships" | "attendance" | "leads" | "prs" | "results";
export type FieldDef = { key: string; label: string; aliases: string[]; required?: boolean };

const person: FieldDef[] = [
  { key: "kilo_id", label: "Kilo member ID", aliases: ["member id", "client id", "id", "kilo id", "customer id", "user id"] },
  { key: "full_name", label: "Full name (if no first/last)", aliases: ["name", "full name", "member", "member name", "client", "client name", "customer"] },
  { key: "first_name", label: "First name", aliases: ["first name", "first", "firstname", "given name"] },
  { key: "last_name", label: "Last name", aliases: ["last name", "last", "lastname", "surname", "family name"] },
  { key: "email", label: "Email", aliases: ["email", "email address", "e-mail"] },
  { key: "phone", label: "Phone", aliases: ["phone", "mobile", "cell", "phone number", "mobile phone", "cell phone"] },
];

// History files from another app (Fenyx Core / Base44 exports put the athlete's email in "created_by" or "user_email").
const athlete: FieldDef[] = [
  { key: "full_name", label: "Athlete name", aliases: ["athlete", "athlete name", "full name", "member", "member name", "user name", "client name"] },
  { key: "first_name", label: "First name", aliases: ["first name", "first", "firstname"] },
  { key: "last_name", label: "Last name", aliases: ["last name", "last", "lastname", "surname"] },
  { key: "email", label: "Email", aliases: ["email", "athlete email", "user email", "member email", "email address", "created by", "created by email", "owner"] },
  { key: "phone", label: "Phone", aliases: ["phone", "mobile", "phone number"] },
];

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  prs: [
    ...athlete,
    { key: "lift", label: "Lift / exercise", aliases: ["lift", "exercise", "movement", "exercise name", "lift name", "movement name", "pr name", "category", "title", "name of lift"], required: true },
    { key: "reps", label: "Reps (1 for a 1-rep max)", aliases: ["reps", "rep max", "rm", "rep scheme", "rep count", "repetitions"] },
    { key: "weight", label: "Weight", aliases: ["weight", "load", "weight lb", "weight lbs", "lbs", "max", "value", "result", "score", "pr value", "amount"], required: true },
    { key: "unit", label: "Unit (lb or kg)", aliases: ["unit", "units", "weight unit", "uom"] },
    { key: "on_date", label: "Date", aliases: ["date", "date achieved", "achieved on", "pr date", "logged on", "performed on", "date logged", "created date", "created at"] },
    { key: "note", label: "Note", aliases: ["note", "notes", "comment", "comments"] },
  ],
  results: [
    ...athlete,
    { key: "workout", label: "Workout name", aliases: ["workout", "workout name", "wod", "wod name", "wod title", "workout title", "benchmark", "title", "metcon", "name of workout"], required: true },
    { key: "score", label: "Score", aliases: ["score", "result", "time", "display", "score display", "total", "rounds", "reps", "value"], required: true },
    { key: "division", label: "Level (Rx / scaled)", aliases: ["rx", "rx scaled", "is rx", "division", "level", "scaling", "scaled"] },
    { key: "on_date", label: "Date", aliases: ["date", "workout date", "wod date", "performed on", "date logged", "created date", "created at"], required: true },
    { key: "note", label: "Note", aliases: ["note", "notes", "comment", "comments"] },
  ],

  members: [
    ...person,
    { key: "birthday", label: "Birthday", aliases: ["birthday", "date of birth", "dob", "birth date", "birthdate"] },
    { key: "status", label: "Status", aliases: ["status", "member status", "membership status", "state"] },
    { key: "joined_on", label: "Join date", aliases: ["join date", "joined", "member since", "start date", "signup date", "created", "created at", "date joined"] },
    { key: "address_line1", label: "Street address", aliases: ["address", "street", "address 1", "address line 1", "street address"] },
    { key: "city", label: "City", aliases: ["city", "town"] },
    { key: "state", label: "State", aliases: ["state", "province", "region"] },
    { key: "postal_code", label: "ZIP", aliases: ["zip", "zip code", "postal code", "postcode"] },
    { key: "gender", label: "Gender", aliases: ["gender", "sex"] },
    { key: "emergency_name", label: "Emergency contact name", aliases: ["emergency contact", "emergency contact name", "emergency name"] },
    { key: "emergency_phone", label: "Emergency contact phone", aliases: ["emergency phone", "emergency contact phone", "emergency number"] },
    { key: "tags", label: "Tags", aliases: ["tags", "labels", "groups"] },
    { key: "source", label: "Source", aliases: ["source", "lead source", "referral source", "how did you hear"] },
    { key: "email_opt_in", label: "Email opt-in (yes/no)", aliases: ["email opt in", "email consent", "marketing emails", "subscribed"] },
    { key: "sms_opt_in", label: "Text opt-in (yes/no)", aliases: ["sms opt in", "sms consent", "text opt in", "text messages"] },
  ],
  memberships: [
    ...person,
    { key: "plan_name", label: "Plan / package name", aliases: ["plan", "package", "membership", "package name", "plan name", "membership name", "product"], required: true },
    { key: "membership_id", label: "Kilo membership ID", aliases: ["membership id", "package id", "subscription id", "purchase id"] },
    { key: "price", label: "Price ($)", aliases: ["price", "amount", "rate", "cost", "monthly price"] },
    { key: "status", label: "Status", aliases: ["status", "membership status", "package status", "state"] },
    { key: "start_date", label: "Start date", aliases: ["start date", "start", "started", "purchase date", "begin date"] },
    { key: "end_date", label: "End / expiry date", aliases: ["end date", "expiry", "expiration", "expires", "expiration date", "end"] },
    { key: "next_bill_date", label: "Next bill date", aliases: ["next bill date", "next billing date", "next payment", "renewal date", "next charge"] },
    { key: "classes_remaining", label: "Classes / credits left", aliases: ["remaining", "classes remaining", "credits", "credits remaining", "sessions remaining", "remaining classes"] },
  ],
  attendance: [
    ...person,
    { key: "checked_in_at", label: "Date / time attended", aliases: ["date", "check in", "check-in", "checked in", "attended", "attended at", "class date", "date time", "start time", "check in time"], required: true },
    { key: "time", label: "Time (if separate column)", aliases: ["time", "class time"] },
    { key: "class_name", label: "Class", aliases: ["class", "class name", "session", "event", "program", "class type"] },
    { key: "attendance_id", label: "Kilo attendance ID", aliases: ["attendance id", "reservation id", "booking id", "check in id"] },
  ],
  leads: [
    ...person,
    { key: "source", label: "Source", aliases: ["source", "lead source", "utm source", "channel"] },
    { key: "interest", label: "Interested in", aliases: ["interest", "interested in", "program", "goal"] },
    { key: "stage", label: "Stage / status", aliases: ["stage", "status", "lead status", "pipeline stage"] },
    { key: "created_at", label: "Date created", aliases: ["created", "created at", "date", "date added", "submitted"] },
    { key: "notes", label: "Notes", aliases: ["notes", "note", "comments", "message"] },
  ],
};

export function autoMap(kind: ImportKind, headers: string[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[_\-.]/g, " ").replace(/\s+/g, " ").trim();
  const used = new Set<string>();
  const map: Record<string, string> = {};
  for (const f of FIELDS[kind]) {
    // exact label first, then aliases in the order listed (so "user email" beats "created by")
    const h = headers.find((h) => !used.has(h) && norm(h) === norm(f.label))
      ?? f.aliases.map((a) => headers.find((h) => !used.has(h) && norm(h) === a)).find(Boolean);
    if (h) { map[f.key] = h; used.add(h); }
  }
  return map;
}

export function parseDate(v: string | undefined | null): string | null {
  if (!v) return null;
  const s = v.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? (Number(m[3]) > 50 ? "19" : "20") + m[3] : m[3];
    return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Parses "2026-11-03 6:00 PM", "11/3/2026 18:00", ISO etc. as Pacific time; returns ISO UTC. */
export function parseDateTime(v: string | undefined | null, time?: string | null, tz = "America/Los_Angeles"): string | null {
  if (!v) return null;
  const date = parseDate(v);
  if (!date) return null;
  const tm = (time || v).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?/i);
  let h = 12, min = 0;
  if (tm) {
    h = Number(tm[1]); min = Number(tm[2]);
    const ap = tm[3]?.toLowerCase().replace(/\./g, "");
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
  }
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(v.trim())) return new Date(v).toISOString();
  // convert wall-clock time in tz to UTC
  const guess = new Date(`${date}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: tz }));
  const offset = guess.getTime() - local.getTime();
  return new Date(guess.getTime() + offset).toISOString();
}

export function yes(v: string | undefined | null) {
  return !!v && /^(y|yes|true|1|subscribed|opted in|on)$/i.test(v.trim());
}

export function mapStatus(v: string | undefined | null): string | null {
  if (!v) return null;
  const s = v.toLowerCase();
  if (/past.?due|overdue|failed|delinquent/.test(s)) return "past_due";
  if (/frozen|freeze|hold|paused|suspend/.test(s)) return "frozen";
  if (/trial|intro/.test(s)) return "trial";
  if (/cancel|terminat/.test(s)) return "cancelled";
  if (/lead|prospect/.test(s)) return "lead";
  if (/inactive|former|expired|ended|archived/.test(s)) return "former";
  if (/active|current|paid/.test(s)) return "active";
  return null;
}

/** How a Kilo membership status lands here (same rule the import uses). */
export function membershipStatus(v: string | undefined | null): "active" | "past_due" | "frozen" | "cancelled" | "expired" {
  const st = mapStatus(v);
  return st === "past_due" ? "past_due" : st === "frozen" ? "frozen" : st === "cancelled" ? "cancelled" : st === "former" ? "expired" : "active";
}

/** What a Kilo file holds, counted the way the import will store it, for the go-live reconciliation. */
export function sourceCounts(kind: ImportKind, rows: Record<string, string>[]) {
  const tally = new Map<string, { plan?: string; status: string; n: number }>();
  const add = (status: string, plan?: string) => {
    const k = `${(plan ?? "").toLowerCase()}|${status}`;
    const cur = tally.get(k) ?? { ...(plan !== undefined ? { plan } : {}), status, n: 0 };
    cur.n++; tally.set(k, cur);
  };
  if (kind === "memberships") {
    for (const r of rows) { const plan = r.plan_name?.trim(); if (plan) add(membershipStatus(r.status), plan); }
    return { rows: rows.length, memberships: [...tally.values()] };
  }
  if (kind === "members") {
    for (const r of rows) add(mapStatus(r.status) ?? "active");
    return { rows: rows.length, people: [...tally.values()] };
  }
  return { rows: rows.length };
}
