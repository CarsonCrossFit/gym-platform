import "server-only";
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "./supabase/server";
import { twilioSend } from "./sms";
import { resendSend } from "./email";
import { sendPush } from "./push";
import { gymBaseUrl } from "@/lib/domains";
import { siteUrl } from "./site";
import { renderTemplate, emailHtml } from "./crm-text";
import { fmtDay, fmtTime } from "./time";

type Admin = ReturnType<typeof supabaseAdmin>;
type Gym = { id: string; slug: string; name: string; tz: string; address: string; phone: string; email: string; review: string };

async function gymFor(admin: Admin, gymId: string, cache: Map<string, Gym>) {
  if (cache.has(gymId)) return cache.get(gymId)!;
  const [{ data: g }, { data: s }] = await Promise.all([
    admin.from("gyms").select("id, slug, name").eq("id", gymId).single(),
    admin.from("gym_settings").select("brand, contact").eq("gym_id", gymId).single(),
  ]);
  const c = (s?.contact ?? {}) as Record<string, string>;
  const gym: Gym = {
    id: gymId, slug: g?.slug ?? "", name: (s?.brand as { name?: string })?.name || g?.name || "the gym",
    tz: c.timezone || "America/Los_Angeles", address: [c.address, c.city].filter(Boolean).join(", "),
    phone: c.phone ?? "", email: c.email ?? "", review: c.google_review_url ?? "",
  };
  cache.set(gymId, gym);
  return gym;
}

type Person = {
  id: string; gym_id: string; first_name: string; last_name: string; preferred_name: string | null; email: string | null; phone: string | null;
  user_id: string | null; household_id: string | null; referral_code: string | null; unsub_token: string | null;
  sms_opt_in: boolean; sms_opted_out_at: string | null; email_unsubscribed_at: string | null; archived_at: string | null;
};
const PERSON_COLS = "id, gym_id, first_name, last_name, preferred_name, email, phone, user_id, household_id, referral_code, unsub_token, sms_opt_in, sms_opted_out_at, email_unsubscribed_at, archived_at";

/** Merge-field values for one person. Lookups that cost a query only run when the text uses them. */
export async function mergeVars(admin: Admin, p: Person, gym: Gym, text: string, extra: Record<string, unknown> = {}, staffUserId?: string | null) {
  const uses = (k: string) => text.includes(`{${k}}`);
  // links point at the gym's own web address when it has one
  const base = /\{(book_intro_link|book_link|app_link|referral_link|google_review_link)\}/.test(text) ? await gymBaseUrl(gym.id, gym.slug) : siteUrl();
  const v: Record<string, string> = {
    first_name: p.preferred_name || p.first_name, last_name: p.last_name, gym_name: gym.name, gym_phone: gym.phone, gym_address: gym.address,
    book_intro_link: `${base}/intro/${gym.slug}`, book_link: `${base}/intro/${gym.slug}`, app_link: `${base}/app`,
    referral_link: `${base}/intro/${gym.slug}${p.referral_code ? `?ref=${p.referral_code}` : ""}`,
    google_review_link: gym.review || `${base}/app`,
    milestone: String(extra.milestone ?? ""), years: String(extra.years ?? ""), pack_left: String(extra.left ?? ""),
  };
  if (uses("staff_name")) {
    let uid = staffUserId ?? null;
    if (!uid) uid = (await admin.from("leads").select("owner_user_id").eq("person_id", p.id).maybeSingle()).data?.owner_user_id ?? null;
    if (!uid) uid = (await admin.from("gym_users").select("user_id").eq("gym_id", gym.id).eq("role", "owner").order("created_at").limit(1).maybeSingle()).data?.user_id ?? null;
    let name = "";
    if (uid) {
      const { data } = await admin.from("gym_users").select("people(first_name, preferred_name)").eq("gym_id", gym.id).eq("user_id", uid).maybeSingle();
      const sp = data?.people as unknown as { first_name: string; preferred_name: string | null } | null;
      name = sp?.preferred_name || sp?.first_name || "";
    }
    v.staff_name = name || gym.name;
  }
  if (uses("next_class")) {
    const { data } = await admin.from("bookings").select("class_sessions(name, starts_at)").eq("person_id", p.id).eq("status", "booked")
      .gte("class_sessions.starts_at", new Date().toISOString()).not("class_sessions", "is", null).limit(20);
    const next = (data ?? []).map((b) => b.class_sessions as unknown as { name: string; starts_at: string } | null)
      .filter((s): s is { name: string; starts_at: string } => !!s && new Date(s.starts_at) > new Date())
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
    v.next_class = next ? `${next.name}, ${fmtDay(next.starts_at, gym.tz)} at ${fmtTime(next.starts_at, gym.tz)}` : "book your next class in the app";
  }
  if (uses("plan")) {
    const { data } = await admin.from("memberships").select("plans(name)").eq("person_id", p.id).in("status", ["active", "trial", "frozen", "past_due"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    v.plan = (data?.plans as unknown as { name: string } | null)?.name ?? "your membership";
  }
  if (uses("update_card_link")) {
    const { data: m } = await admin.from("memberships").select("id, update_card_token").or(`person_id.eq.${p.id},payer_person_id.eq.${p.id}`)
      .in("status", ["active", "past_due", "trial", "frozen"]).order("status", { ascending: false }).limit(1).maybeSingle();
    let token = m?.update_card_token ?? null;
    if (m && !token) {
      token = randomBytes(24).toString("base64url");
      await admin.from("memberships").update({ update_card_token: token }).eq("id", m.id);
    }
    v.update_card_link = token ? `${siteUrl()}/billing/update/${token}` : `${siteUrl()}/app/membership`;
  }
  return v;
}

export function unsubscribeUrl(token: string | null) {
  return token ? `${siteUrl()}/u/${token}` : `${siteUrl()}/app/account`;
}

/**
 * Sends every queued message that's due (staff replies, campaigns, automations).
 * Rows are claimed first so two runs never double-send. Each row ends as sent / failed /
 * not_sent with the reason, which shows on the person's timeline.
 */
export async function deliverQueued(opts: { gymId?: string; ids?: string[]; limit?: number } = {}) {
  const admin = supabaseAdmin();
  let q = admin.from("activities").select("id").eq("status", "queued").lte("send_at", new Date().toISOString()).order("send_at").limit(opts.limit ?? 200);
  if (opts.gymId) q = q.eq("gym_id", opts.gymId);
  if (opts.ids?.length) q = q.in("id", opts.ids);
  const { data: due } = await q;
  if (!due?.length) return 0;
  const { data: rows } = await admin.from("activities").update({ status: "sending" }).in("id", due.map((d) => d.id)).eq("status", "queued")
    .select("id, gym_id, person_id, kind, subject, body, is_marketing, campaign_id, automation_id, meta, created_by");
  if (!rows?.length) return 0;
  const gyms = new Map<string, Gym>();
  const personIds = [...new Set(rows.map((r) => r.person_id))];
  const { data: people } = await admin.from("people").select(PERSON_COLS).in("id", personIds);
  const byId = new Map(((people ?? []) as Person[]).map((p) => [p.id, p]));
  let sent = 0;
  for (const m of rows) {
    const p = byId.get(m.person_id);
    const finish = (patch: Record<string, unknown>) => admin.from("activities").update(patch).eq("id", m.id);
    if (!p || p.archived_at) { await finish({ status: "not_sent", error: "archived" }); continue; }
    const gym = await gymFor(admin, m.gym_id, gyms);
    const meta = (m.meta ?? {}) as Record<string, unknown>;
    const vars = await mergeVars(admin, p, gym, `${m.subject ?? ""} ${m.body}`, (meta.ctx ?? {}) as Record<string, unknown>, m.created_by);
    const body = renderTemplate(m.body, vars);
    const subject = m.subject ? renderTemplate(m.subject, vars) : gym.name;
    let res: { ok: boolean; id?: string; error?: string };
    if (m.kind === "text") {
      // last-second consent check: someone may have replied STOP after this was queued
      if (p.sms_opted_out_at) res = { ok: false, error: "replied STOP to texts" };
      else res = await twilioSend(m.gym_id, p.phone ?? "", body);
    } else if (m.kind === "email") {
      if (!p.email) res = { ok: false, error: "no email" };
      else if (m.is_marketing && p.email_unsubscribed_at) res = { ok: false, error: "unsubscribed from email" };
      else {
        const unsub = unsubscribeUrl(p.unsub_token);
        const footer = `${gym.name}${gym.address ? ` · ${gym.address}` : ""}`;
        const html = emailHtml(body, footer) + (m.is_marketing || m.campaign_id || m.automation_id
          ? `<p style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:12px;color:#71717a">Don't want these emails? <a href="${unsub}">Unsubscribe</a>.</p>` : "");
        res = await resendSend({
          to: p.email, subject, html, text: `${body}\n\n${footer}${m.is_marketing ? `\nUnsubscribe: ${unsub}` : ""}`, replyTo: gym.email || null, fromName: gym.name,
          headers: { "List-Unsubscribe": `<${unsub.replace("/u/", "/api/unsub/")}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        });
      }
    } else if (m.kind === "push" || m.kind === "app") {
      let users = p.user_id ? [p.user_id] : [];
      if (!users.length && p.household_id) {
        const { data: parents } = await admin.from("people").select("user_id").eq("household_id", p.household_id).eq("household_role", "adult").not("user_id", "is", null);
        users = (parents ?? []).map((x) => x.user_id as string);
      }
      const url = m.kind === "app" ? "/app/messages" : "/app";
      let n = 0;
      for (const u of users) n += await sendPush(u, { title: m.kind === "app" ? `Message from ${gym.name}` : gym.name, body, url });
      // in-app messages live in the member's Messages screen even without push
      res = m.kind === "app" ? { ok: true } : n > 0 ? { ok: true } : { ok: false, error: users.length ? "push isn't turned on on their phone" : "doesn't use the app" };
      if (m.kind === "push" && n > 0) await admin.from("notifications").insert({ gym_id: m.gym_id, person_id: p.id, kind: "message", title: gym.name, body, url, channels: [], sent_at: new Date().toISOString() });
    } else res = { ok: false, error: "unknown channel" };
    const notConnected = !res.ok && /isn't connected yet/.test(res.error ?? "");
    await finish({
      status: res.ok ? "sent" : notConnected || /STOP|unsubscribed|no email|doesn't use|push isn't/.test(res.error ?? "") ? "not_sent" : "failed",
      error: res.ok ? null : res.error, provider_id: res.id ?? null, body, subject: m.kind === "email" ? subject : m.subject,
    });
    if (res.ok) sent++;
  }
  return sent;
}
