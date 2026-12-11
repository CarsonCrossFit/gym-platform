import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { sendPush } from "./push";
import { sendSms } from "./sms";
import { sendEmail } from "./email";
import { siteUrl } from "./site";
import { iconUrl } from "./app-icon";
import type { Brand } from "./types";

/**
 * Delivers notifications the database queued (waitlist promotions, class cancellations...).
 * Each one is always visible in the member app; push / text / email go out when set up.
 * Called right after the action that created them, and again by the daily job for anything missed.
 */
export async function deliverPending(gymId?: string) {
  const admin = supabaseAdmin();
  let q = admin.from("notifications").select("id, gym_id, person_id, title, body, url, channels")
    .is("sent_at", null).gte("created_at", new Date(Date.now() - 2 * 86400000).toISOString()).order("created_at").limit(200);
  if (gymId) q = q.eq("gym_id", gymId);
  const { data: rows } = await q;
  if (!rows?.length) return 0;
  // claim them first so two deliveries running together don't double-send
  const { data: claimed } = await admin.from("notifications").update({ sent_at: new Date().toISOString() })
    .in("id", rows.map((r) => r.id)).is("sent_at", null).select("id");
  const ids = new Set((claimed ?? []).map((r) => r.id));
  const personIds = [...new Set(rows.map((r) => r.person_id))];
  const { data: people } = await admin.from("people").select("id, user_id, household_id, household_role, phone, email, sms_opt_in, email_opt_in").in("id", personIds);
  const byId = new Map((people ?? []).map((p) => [p.id, p]));
  // kids have no login: their parent's phone gets the push
  const hh = [...new Set((people ?? []).filter((p) => !p.user_id && p.household_id).map((p) => p.household_id))];
  const { data: parents } = hh.length ? await admin.from("people").select("household_id, user_id").in("household_id", hh).eq("household_role", "adult").not("user_id", "is", null) : { data: [] };
  let sent = 0;
  for (const n of rows) {
    if (!ids.has(n.id)) continue;
    const p = byId.get(n.person_id);
    if (!p) continue;
    const url = n.url ? new URL(n.url, siteUrl()).toString() : siteUrl();
    const ch: string[] = n.channels ?? [];
    const users = p.user_id ? [p.user_id] : (parents ?? []).filter((x) => x.household_id === p.household_id).map((x) => x.user_id as string);
    if (ch.includes("push")) for (const u of users) sent += await sendPush(u, { title: n.title, body: n.body, url: n.url ?? "/app", icon: await gymIcon(n.gym_id) });
    if (ch.includes("sms") && (await sendSms(n.gym_id, p.phone, `${n.title} ${n.body}`, p.sms_opt_in))) sent++;
    if (ch.includes("email") && p.email &&
        (await sendEmail(p.email, n.title, `<p>${esc(n.body)}</p><p><a href="${url}">Open the app</a></p>`, n.gym_id))) sent++;
  }
  return sent;
}
const icons = new Map<string, string>();
/** The gym's own icon for the notification (see /app-icon). */
async function gymIcon(gymId: string) {
  if (!icons.has(gymId)) {
    const { data } = await supabaseAdmin().from("gym_settings").select("brand").eq("gym_id", gymId).maybeSingle();
    icons.set(gymId, iconUrl(gymId, (data?.brand ?? {}) as Brand, 192));
  }
  return icons.get(gymId)!;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
