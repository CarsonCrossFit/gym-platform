// Phase 5 shared, pure helpers (no server imports): merge fields, automation
// vocabulary, segment fields, Twilio signature check.
import { createHmac, timingSafeEqual } from "node:crypto";

export const CHANNELS = [
  { key: "sms", label: "Text", short: "Text" },
  { key: "email", label: "Email", short: "Email" },
  { key: "app", label: "In-app message", short: "App" },
  { key: "push", label: "Push notification", short: "Push" },
] as const;
export type Channel = (typeof CHANNELS)[number]["key"];
export const channelLabel = (c: string) => CHANNELS.find((x) => x.key === c)?.label ?? c;
/** activities.kind for a channel */
export const kindOf = (c: string) => (c === "sms" ? "text" : c);
export const channelOfKind = (k: string) => (k === "text" ? "sms" : k);

export const MERGE_FIELDS_ALL: { key: string; label: string }[] = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "gym_name", label: "Gym name" },
  { key: "staff_name", label: "Your first name (or their lead owner's)" },
  { key: "next_class", label: "Their next booked class" },
  { key: "plan", label: "Their plan" },
  { key: "update_card_link", label: "Link to update their card" },
  { key: "book_intro_link", label: "Link to book an intro" },
  { key: "referral_link", label: "Their bring-a-friend link" },
  { key: "app_link", label: "Link to the member app" },
  { key: "google_review_link", label: "Your Google review link" },
  { key: "gym_phone", label: "Gym phone" },
  { key: "gym_address", label: "Gym address" },
];
/** Extra fields that only exist for some automations */
export const AUTOMATION_FIELDS: Record<string, { key: string; label: string }[]> = {
  class_milestone: [{ key: "milestone", label: "Class count, e.g. 50" }],
  anniversary: [{ key: "years", label: "Years as a member" }],
  pack_low: [{ key: "pack_left", label: "Classes left" }],
  pack_expiring: [{ key: "pack_left", label: "Classes left" }],
};

export const TRIGGERS: { key: string; label: string; hint: string; group: string }[] = [
  { key: "lead_created", label: "A new lead comes in", hint: "From the intro page, website form, ads or staff", group: "Leads" },
  { key: "intro_no_show", label: "A lead misses their intro", hint: "Marked no-show (automatic an hour after)", group: "Leads" },
  { key: "lead_lost", label: "A lead is marked lost", hint: "Moved to Lost on the pipeline", group: "Leads" },
  { key: "member_joined", label: "Someone becomes a member", hint: "Lead or trial turns active (or a former member comes back)", group: "Members" },
  { key: "risk_yellow", label: "A member turns yellow", hint: "Attendance is slipping", group: "Members" },
  { key: "risk_red", label: "A member turns red", hint: "Likely to cancel", group: "Members" },
  { key: "class_milestone", label: "A class milestone", hint: "10th, 50th, 100th, 250th class…", group: "Members" },
  { key: "anniversary", label: "Membership anniversary", hint: "Each year since they joined (9 AM)", group: "Members" },
  { key: "birthday", label: "Birthday", hint: "On their birthday (9 AM)", group: "Members" },
  { key: "payment_failed", label: "A payment fails", hint: "Membership goes past due", group: "Billing" },
  { key: "pack_low", label: "Pack running low", hint: "2 classes left", group: "Billing" },
  { key: "pack_expiring", label: "Pack expiring", hint: "7 days before it expires (9 AM)", group: "Billing" },
  { key: "member_cancelled", label: "A member cancels", hint: "Status turns cancelled", group: "Billing" },
  { key: "tag_added", label: "A tag is added", hint: "Pick the tag", group: "Other" },
];
export const triggerLabel = (k: string) => TRIGGERS.find((t) => t.key === k)?.label ?? k;

export const CHECKS: { key: string; label: string; needs?: "count_days" | "days" | "value" | "risk" }[] = [
  { key: "no_intro_booked", label: "They still haven't booked an intro" },
  { key: "still_lead", label: "They're still a lead (not joined or lost)" },
  { key: "still_member", label: "They're still a member" },
  { key: "still_cancelled", label: "They haven't come back" },
  { key: "still_lost", label: "The lead is still lost" },
  { key: "still_past_due", label: "The payment is still failing" },
  { key: "foundations_pending", label: "Foundations isn't done yet" },
  { key: "visits_at_least", label: "They came at least … times in … days", needs: "count_days" },
  { key: "no_visit_days", label: "No visit in … days", needs: "days" },
  { key: "risk_is", label: "Their risk is …", needs: "risk" },
  { key: "has_tag", label: "They have the tag …", needs: "value" },
  { key: "not_tag", label: "They don't have the tag …", needs: "value" },
  { key: "pack_low", label: "Their pack is still low" },
];

export type Step =
  | { type: "wait"; days?: number; hours?: number; minutes?: number }
  | { type: "if"; check: string; value?: string; days?: number; count?: number }
  | { type: "send"; channel: Channel; subject?: string; body: string }
  | { type: "task"; title: string; assign?: string; due_days?: number }
  | { type: "tag"; add?: string; remove?: string }
  | { type: "stage"; stage: string }
  | { type: "notify"; to?: string; body?: string };

export const ASSIGNEES = [
  { key: "coach", label: "Their coach (who taught their last class)" },
  { key: "lead_owner", label: "Their lead owner" },
  { key: "managers", label: "A manager" },
  { key: "owner", label: "The owner" },
];

export function waitLabel(s: { days?: number; hours?: number; minutes?: number }) {
  if (s.days) return `${s.days} ${s.days === 1 ? "day" : "days"}`;
  if (s.hours) return `${s.hours} ${s.hours === 1 ? "hour" : "hours"}`;
  return `${s.minutes ?? 0} minutes`;
}

export function checkLabel(s: { check: string; value?: string; days?: number; count?: number }) {
  switch (s.check) {
    case "visits_at_least": return `They came at least ${s.count ?? 8} times in ${s.days ?? 30} days`;
    case "no_visit_days": return `No visit in ${s.days ?? 7} days`;
    case "risk_is": return `Their risk is ${s.value ?? "red"}`;
    case "has_tag": return `They have the tag "${s.value ?? ""}"`;
    case "not_tag": return `They don't have the tag "${s.value ?? ""}"`;
    default: return CHECKS.find((c) => c.key === s.check)?.label ?? s.check;
  }
}

/** One-line description of a step, for the builder and the test log. */
export function stepSummary(s: Step): string {
  switch (s.type) {
    case "wait": return `Wait ${waitLabel(s)}`;
    case "if": return `Only continue if: ${checkLabel(s)}`;
    case "send": return `Send ${channelLabel(s.channel).toLowerCase()}${s.subject ? `: ${s.subject}` : ""}`;
    case "task": return `Create a task: ${s.title}`;
    case "tag": return [s.add && `Add tag "${s.add}"`, s.remove && `Remove tag "${s.remove}"`].filter(Boolean).join(", ") || "Tag";
    case "stage": return `Move the lead to ${s.stage}`;
    case "notify": return "Alert staff";
  }
}

/** Day each step happens on (waits add up), for the builder's timeline. */
export function stepDays(steps: Step[]) {
  let day = 0;
  return steps.map((s) => {
    if (s.type === "wait") day += (s.days ?? 0) + (s.hours ?? 0) / 24 + (s.minutes ?? 0) / 1440;
    return day;
  });
}
export function dayLabel(d: number) {
  if (d === 0) return "Right away";
  if (d < 1) return `After ${Math.round(d * 24)} h`;
  return `Day ${Math.round(d * 10) / 10}`;
}

// ---------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------
export type SegmentFilter = {
  status?: string[]; lifecycle?: string[]; plan_ids?: string[]; program?: string; tags_any?: string[]; tags_none?: string[];
  risk?: string[]; no_visit_days?: number; visited_within_days?: number; joined_within_days?: number; joined_before_days?: number;
  birthday_month?: number; lead_stage?: string[]; source?: string[]; has_kids?: boolean; has_phone?: boolean; has_email?: boolean;
};
export const STATUS_OPTIONS = [
  { key: "active", label: "Active" }, { key: "trial", label: "Trial" }, { key: "frozen", label: "Frozen" },
  { key: "past_due", label: "Past due" }, { key: "lead", label: "Lead" }, { key: "cancelled", label: "Cancelled" }, { key: "former", label: "Former" },
];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Plain-English description of a filter ("Active members · no visit in 10 days"). */
export function describeFilter(f: SegmentFilter, names: { plans?: Record<string, string>; stages?: Record<string, string> } = {}) {
  const parts: string[] = [];
  const lbl = (k: string) => STATUS_OPTIONS.find((s) => s.key === k)?.label ?? k;
  if (f.status?.length) parts.push(f.status.map(lbl).join(" or "));
  if (f.lifecycle?.length) parts.push(`stage: ${f.lifecycle.join(", ")}`);
  if (f.plan_ids?.length) parts.push(`on ${f.plan_ids.map((id) => names.plans?.[id] ?? "a plan").join(" or ")}`);
  if (f.program) parts.push(`in ${f.program}`);
  if (f.risk?.length) parts.push(`risk ${f.risk.join(" or ")}`);
  if (f.no_visit_days) parts.push(`no visit in ${f.no_visit_days} days`);
  if (f.visited_within_days) parts.push(`visited in the last ${f.visited_within_days} days`);
  if (f.joined_within_days) parts.push(`joined in the last ${f.joined_within_days} days`);
  if (f.joined_before_days) parts.push(`joined more than ${f.joined_before_days} days ago`);
  if (f.birthday_month) parts.push(`birthday in ${MONTHS[f.birthday_month - 1]}`);
  if (f.lead_stage?.length) parts.push(`lead stage ${f.lead_stage.map((s) => names.stages?.[s] ?? s).join(" or ")}`);
  if (f.source?.length) parts.push(`from ${f.source.join(" or ")}`);
  if (f.tags_any?.length) parts.push(`tagged ${f.tags_any.join(" or ")}`);
  if (f.tags_none?.length) parts.push(`not tagged ${f.tags_none.join(", ")}`);
  if (f.has_kids !== undefined) parts.push(f.has_kids ? "with kids" : "without kids");
  if (f.has_phone !== undefined) parts.push(f.has_phone ? "with a phone" : "no phone");
  if (f.has_email !== undefined) parts.push(f.has_email ? "with an email" : "no email");
  return parts.length ? parts.join(" · ") : "Everyone";
}

/** Drops empty keys so the filter stays small and readable. */
export function cleanFilter(f: SegmentFilter): SegmentFilter {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "number" && !Number.isFinite(v))) continue;
    out[k] = v;
  }
  return out as SegmentFilter;
}

// ---------------------------------------------------------------------------
// Twilio
// ---------------------------------------------------------------------------
/** X-Twilio-Signature: base64(HMAC-SHA1(authToken, url + sorted key/value pairs)). */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
}
export function twilioValid(authToken: string, signature: string | null, url: string, params: Record<string, string>) {
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(signature);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Resend webhooks are signed with Svix: base64(HMAC-SHA256(secret, `${id}.${timestamp}.${body}`)). */
export function svixValid(secret: string, id: string | null, ts: string | null, sigHeader: string | null, body: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!id || !ts || !sigHeader) return false;
  if (Math.abs(nowSec - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return sigHeader.split(" ").some((part) => {
    const [, sig] = part.split(",");
    if (!sig) return false;
    const a = Buffer.from(sig), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

export const STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"];
export const START_WORDS = ["START", "UNSTOP", "YES", "OPTIN"];
export const HELP_WORDS = ["HELP", "INFO"];
export function keywordOf(body: string) {
  const k = body.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (STOP_WORDS.includes(k)) return "stop";
  if (START_WORDS.includes(k)) return "start";
  if (HELP_WORDS.includes(k)) return "help";
  return null;
}
