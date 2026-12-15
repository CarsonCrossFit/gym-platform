// Pure helpers for the CRM (no server imports, so they can be unit tested and used in the browser).

export const LEAD_SOURCES = ["Website form", "Walk-in", "Phone call", "Instagram", "Facebook lead ad", "Google", "Referral", "Event", "Bring-a-friend", "Other"];
export const INTERESTS = ["CrossFit", "Bootcamp", "Olympic lifting", "Youth", "Personal training", "Nutrition"];
export const BEST_TIMES = ["Early morning", "Mornings", "Lunchtime", "Afternoons", "Evenings", "Weekends"];
export const LOST_REASONS = ["Price", "Schedule / time", "Location / distance", "Joined another gym", "Not ready yet", "No response", "Injury / health", "Other"];

export const STAGE_TONE: Record<string, "gray" | "blue" | "violet" | "yellow" | "green" | "red" | "brand"> = {
  new: "brand", contacted: "blue", intro_booked: "violet", intro_showed: "violet", offer_made: "yellow", no_show: "red", won: "green", lost: "gray",
};

export const LIFECYCLE: Record<string, { label: string; tone: "gray" | "blue" | "violet" | "yellow" | "green" | "red" | "brand"; hint: string }> = {
  lead: { label: "Lead", tone: "brand", hint: "Hasn't joined yet" },
  onboarding: { label: "Onboarding", tone: "violet", hint: "First 30 days" },
  active: { label: "Active", tone: "green", hint: "Coming in regularly" },
  at_risk: { label: "At risk", tone: "red", hint: "Slipping or past due" },
  frozen: { label: "Frozen", tone: "blue", hint: "On a freeze" },
  cancelled: { label: "Cancelled", tone: "gray", hint: "Recently cancelled" },
  former: { label: "Former", tone: "gray", hint: "Win-back list" },
};

/** Merge fields people can use in templates. */
export const MERGE_FIELDS: { key: string; label: string }[] = [
  { key: "first_name", label: "Their first name" },
  { key: "staff_name", label: "Lead owner's first name" },
  { key: "gym_name", label: "Gym name" },
  { key: "gym_address", label: "Gym address" },
  { key: "gym_phone", label: "Gym phone" },
  { key: "intro_day", label: "Intro day, e.g. Tue, Dec 9" },
  { key: "intro_time", label: "Intro time, e.g. 6:00 PM" },
  { key: "book_link", label: "Link to pick an intro time" },
];

/** Fills {merge_fields}. Unknown fields are left out; extra blank lines are tidied. */
export function renderTemplate(body: string, vars: Record<string, string | null | undefined>) {
  return body
    .replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] ?? "").toString())
    .replace(/ +([.,!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Text messages: how many segments (cost) a body takes. */
export function smsSegments(body: string) {
  const gsm = /^[\x0A\x0D\x20-\x7E£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¡ÄÖÑÜ§¿äöñüà€]*$/.test(body);
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  return body.length <= single ? 1 : Math.ceil(body.length / multi);
}

export function emailHtml(text: string, footer?: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const linked = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  const paras = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${linked(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#18181b;max-width:560px">${paras}${footer ? `<p style="margin-top:24px;font-size:12px;color:#71717a">${esc(footer)}</p>` : ""}</div>`;
}

const UTM_KEYS = ["source", "medium", "campaign", "term", "content"] as const;
/** utm_* query params -> { source, medium, ... } */
export function utmFrom(params: URLSearchParams | Record<string, string | undefined>) {
  const get = (k: string) => (params instanceof URLSearchParams ? params.get(k) : params[k]) ?? undefined;
  const out: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = get(`utm_${k}`);
    if (v) out[k] = v.slice(0, 120);
  }
  return out;
}

/** Guesses a lead source from UTM / referrer when the form doesn't say. */
export function sourceFrom(utm: Record<string, string>, referrer?: string | null) {
  const s = `${utm.source ?? ""} ${referrer ?? ""}`.toLowerCase();
  if (/instagram|ig\b/.test(s)) return "Instagram";
  if (/facebook|fb\b|meta/.test(s)) return "Facebook lead ad";
  if (/google|gclid/.test(s)) return "Google";
  return "Website form";
}

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/**
 * Normalizes a lead posted by Zapier, Make, a website builder or a raw Meta lead-ad payload
 * into submit_lead()'s shape. Accepts snake_case, camelCase, "Full Name" style keys and
 * Meta's field_data: [{ name, values: [] }].
 */
export function parseLeadPayload(body: Json) {
  const flat: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    const key = k.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const val = Array.isArray(v) ? str(v[0]) : str(v);
    if (val && !flat[key]) flat[key] = val;
  };
  const walk = (o: Json) => {
    for (const [k, v] of Object.entries(o)) {
      if (k === "field_data" && Array.isArray(v)) {
        for (const f of v as { name?: string; values?: unknown[] }[]) if (f?.name) put(f.name, f.values);
      } else if (v && typeof v === "object" && !Array.isArray(v) && ["lead", "data", "fields", "contact"].includes(k)) {
        walk(v as Json);
      } else put(k, v);
    }
  };
  walk(body);
  const pick = (...keys: string[]) => keys.map((k) => flat[k]).find(Boolean) ?? "";
  const name = pick("full_name", "name", "fullname", "your_name");
  const utm: Record<string, string> = {};
  for (const k of UTM_KEYS) { const v = pick(`utm_${k}`); if (v) utm[k] = v; }
  const yes = (v: string) => /^(1|true|yes|y|on|checked|agree)/i.test(v);
  return {
    first_name: pick("first_name", "firstname", "first", "given_name"),
    last_name: pick("last_name", "lastname", "last", "family_name", "surname"),
    name,
    email: pick("email", "email_address", "e_mail"),
    phone: pick("phone", "phone_number", "mobile", "cell", "telephone"),
    interest: pick("interest", "program", "interested_in", "what_are_you_interested_in"),
    goal: pick("goal", "goals", "what_is_your_main_goal") || pick("message", "notes"),
    /** A question or message typed into the form; it lands in the Messages inbox so staff can answer it. */
    message: pick("message", "question", "comments", "comment", "your_message", "how_can_we_help"),
    best_time: pick("best_time", "best_time_to_reach_you", "preferred_time"),
    source: pick("source", "lead_source", "platform") || (flat.ad_id || flat.form_id || flat.leadgen_id ? "Facebook lead ad" : ""),
    external_id: pick("leadgen_id", "lead_id", "external_id", "id"),
    ref: pick("ref", "referral_code"),
    sms_opt_in: yes(pick("sms_opt_in", "sms_consent", "text_opt_in", "agree_to_texts")),
    email_opt_in: yes(pick("email_opt_in", "email_consent", "marketing_opt_in")),
    utm,
  };
}
