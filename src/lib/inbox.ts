import "server-only";
import { supabaseAdmin, supabaseServer } from "./supabase/server";
import { mergeVars } from "./messaging";
import type { Msg, ThreadPerson } from "@/components/thread";
import type { GymContext } from "./context";

export type ConvoRow = {
  person_id: string; assigned_to: string | null; status: string; unread: number; last_at: string; last_preview: string | null;
  last_direction: string | null; last_channel: string | null; first_name: string; last_name: string; photo_url: string | null; person_status: string;
};

export async function listConversations(ctx: GymContext, f: { filter: string; q?: string }) {
  const supabase = await supabaseServer();
  let q = supabase.from("conversations")
    .select("person_id, assigned_to, status, unread, last_at, last_preview, last_direction, last_channel, people!inner(first_name, last_name, photo_url, status, archived_at)")
    .eq("gym_id", ctx.gymId).is("people.archived_at", null).order("last_at", { ascending: false }).limit(150);
  if (f.filter === "open") q = q.eq("status", "open");
  if (f.filter === "unread") q = q.gt("unread", 0);
  if (f.filter === "mine") q = q.eq("assigned_to", ctx.userId).eq("status", "open");
  if (f.filter === "done") q = q.eq("status", "done");
  if (f.q) q = q.or(`first_name.ilike.%${f.q.replace(/[%,()]/g, "")}%,last_name.ilike.%${f.q.replace(/[%,()]/g, "")}%`, { referencedTable: "people" });
  const { data } = await q;
  return (data ?? []).map((c) => {
    const p = c.people as unknown as { first_name: string; last_name: string; photo_url: string | null; status: string };
    return { ...c, first_name: p.first_name, last_name: p.last_name, photo_url: p.photo_url, person_status: p.status } as ConvoRow;
  });
}

export async function unreadCount(gymId: string) {
  const supabase = await supabaseServer();
  const { count } = await supabase.from("conversations").select("id", { count: "exact", head: true }).eq("gym_id", gymId).gt("unread", 0);
  return count ?? 0;
}

const PERSON = "id, gym_id, first_name, last_name, preferred_name, phone, email, user_id, household_id, referral_code, unsub_token, sms_opt_in, sms_opt_in_at, sms_opt_in_source, sms_opted_out_at, email_opt_in, email_unsubscribed_at, archived_at, status, photo_url";

/** One person's message history (texts, emails, app, push, calls, notes), oldest first, plus what the composer needs. */
export async function getThread(ctx: GymContext, personId: string) {
  const supabase = await supabaseServer();
  const admin = supabaseAdmin();
  const { data: person } = await supabase.from("people").select(PERSON).eq("id", personId).eq("gym_id", ctx.gymId).maybeSingle();
  if (!person) return null;
  const [{ data: rows }, { data: convo }, { data: replies }, { data: staff }, { data: autos }, { data: consent }] = await Promise.all([
    supabase.from("activities").select("id, kind, direction, status, error, subject, body, created_at, created_by, automation_id, campaign_id, meta")
      .eq("person_id", personId).in("kind", ["text", "email", "app", "push", "call", "note"])
      .order("created_at", { ascending: false }).limit(200),
    supabase.from("conversations").select("assigned_to, status, unread").eq("person_id", personId).maybeSingle(),
    supabase.from("saved_replies").select("id, title, body").eq("gym_id", ctx.gymId).order("sort_order"),
    admin.from("gym_users").select("user_id, people(first_name)").eq("gym_id", ctx.gymId).neq("role", "member"),
    supabase.from("automations").select("id, name").eq("gym_id", ctx.gymId),
    supabase.from("consent_events").select("channel, action, source, created_at").eq("person_id", personId).order("created_at", { ascending: false }).limit(10),
  ]);
  const names = new Map((staff ?? []).map((s) => [s.user_id, (s.people as unknown as { first_name: string } | null)?.first_name ?? "Staff"]));
  const autoNames = new Map((autos ?? []).map((a) => [a.id, a.name]));
  const messages: Msg[] = (rows ?? []).reverse().map((r) => {
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    return {
      id: r.id, kind: r.kind, direction: r.direction, status: r.status, error: r.error, subject: r.subject, body: r.body, created_at: r.created_at,
      author: r.created_by ? names.get(r.created_by) ?? null : null,
      automation: r.automation_id ? autoNames.get(r.automation_id) ?? "Automation" : meta.auto ? "Automatic" : null,
      campaign: !!r.campaign_id, test: !!meta.test,
      call: r.kind === "call" && meta.voice ? { id: String(meta.call_id ?? ""), outcome: String(meta.outcome ?? ""), rec: Number(meta.rec ?? 0) } : undefined,
    };
  });
  const { data: g } = await supabase.from("gyms").select("slug").eq("id", ctx.gymId).single();
  const gym = { id: ctx.gymId, slug: g?.slug ?? ctx.gymSlug, name: ctx.gymName, tz: ctx.settings.contact.timezone || "America/Los_Angeles",
    address: [ctx.settings.contact.address, ctx.settings.contact.city].filter(Boolean).join(", "), phone: ctx.settings.contact.phone ?? "",
    email: ctx.settings.contact.email ?? "", review: ctx.settings.contact.google_review_url ?? "" };
  // preview values (no card link token is created just for a preview)
  const preview = await mergeVars(admin, person as never, gym, "{staff_name}{next_class}{plan}", {}, ctx.userId);
  preview.update_card_link = "[their update-card link]";
  const threadPerson: ThreadPerson = {
    id: person.id, first_name: person.preferred_name || person.first_name, phone: person.phone, email: person.email, user_id: person.user_id,
    sms_opt_in: person.sms_opt_in, sms_opted_out_at: person.sms_opted_out_at, email_unsubscribed_at: person.email_unsubscribed_at,
  };
  return { person, threadPerson, messages, convo, replies: replies ?? [], preview, consent: consent ?? [] };
}
