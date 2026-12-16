import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { sendSms, twilioReady, twilioSend } from "./sms";
import { sendEmail } from "./email";
import { sendPush } from "./push";
import { gymBaseUrl } from "@/lib/domains";
import { siteUrl } from "./site";
import { deliverPending } from "./notify";
import { deliverQueued } from "./messaging";
import { renderTemplate, emailHtml } from "./crm-text";
import { fmtDay, fmtTime } from "./time";
import { money } from "./utils";

type Admin = ReturnType<typeof supabaseAdmin>;

type GymInfo = { id: string; slug: string; name: string; tz: string; address: string; phone: string };
async function gymInfo(admin: Admin, gymId: string, cache: Map<string, GymInfo>) {
  if (cache.has(gymId)) return cache.get(gymId)!;
  const { data: g } = await admin.from("gyms").select("id, slug, name").eq("id", gymId).single();
  const { data: s } = await admin.from("gym_settings").select("brand, contact").eq("gym_id", gymId).single();
  const c = (s?.contact ?? {}) as Record<string, string>;
  const info: GymInfo = {
    id: gymId, slug: g?.slug ?? "", name: (s?.brand as { name?: string })?.name || g?.name || "the gym",
    tz: c.timezone || "America/Los_Angeles",
    address: [c.address, c.city].filter(Boolean).join(", "),
    phone: c.phone ?? "",
  };
  cache.set(gymId, info);
  return info;
}

export function introLink(slug: string, ref?: string | null, base = siteUrl()) {
  return `${base}/intro/${slug}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
}

/** First name of a login (lead owner) for {staff_name}. */
async function staffFirstName(admin: Admin, gymId: string, userId: string | null) {
  // No lead owner yet: sign as the gym owner rather than "<gym> from <gym>".
  if (!userId) userId = (await admin.from("gym_users").select("user_id").eq("gym_id", gymId).eq("role", "owner").order("created_at").limit(1).maybeSingle()).data?.user_id ?? null;
  if (!userId) return null;
  const { data } = await admin.from("gym_users").select("person_id, email, people(first_name, preferred_name)").eq("gym_id", gymId).eq("user_id", userId).maybeSingle();
  const p = data?.people as unknown as { first_name: string; preferred_name: string | null } | null;
  return p?.preferred_name || p?.first_name || null;
}

/**
 * Sends scheduled messages that are due (speed-to-lead welcome, intro confirmation and
 * reminders, no-show follow-up). Texts only go to people who agreed to texts; emails are
 * replies to their own request, so they go to anyone with an email. Each send (or why it
 * didn't go) is written to the person's timeline.
 */
export async function deliverScheduled(gymId?: string) {
  const admin = supabaseAdmin();
  let q = admin.from("scheduled_messages").select("id, gym_id, person_id, template_key, appointment_id")
    .is("sent_at", null).is("cancelled_at", null).lte("send_at", new Date().toISOString())
    .gte("send_at", new Date(Date.now() - 2 * 86400000).toISOString()).order("send_at").limit(100);
  if (gymId) q = q.eq("gym_id", gymId);
  const { data: due } = await q;
  if (!due?.length) return 0;
  const { data: claimed } = await admin.from("scheduled_messages").update({ sent_at: new Date().toISOString() })
    .in("id", due.map((d) => d.id)).is("sent_at", null).select("id");
  const ok = new Set((claimed ?? []).map((c) => c.id));
  const gyms = new Map<string, GymInfo>();
  let sent = 0;
  for (const m of due) {
    if (!ok.has(m.id)) continue;
    const g = await gymInfo(admin, m.gym_id, gyms);
    const [{ data: p }, { data: lead }, { data: appt }, { data: tpls }] = await Promise.all([
      admin.from("people").select("first_name, preferred_name, email, phone, sms_opt_in, archived_at").eq("id", m.person_id).single(),
      admin.from("leads").select("owner_user_id, stage").eq("person_id", m.person_id).maybeSingle(),
      m.appointment_id ? admin.from("appointments").select("starts_at, status").eq("id", m.appointment_id).maybeSingle() : Promise.resolve({ data: null }),
      admin.from("message_templates").select("channel, subject, body").eq("gym_id", m.gym_id).eq("key", m.template_key).eq("is_active", true),
    ]);
    const result: Record<string, string> = {};
    if (!p || p.archived_at || (appt && appt.status === "cancelled")) {
      await admin.from("scheduled_messages").update({ result: { skipped: "no longer needed" } }).eq("id", m.id);
      continue;
    }
    const staff = (await staffFirstName(admin, m.gym_id, lead?.owner_user_id ?? null)) ?? g.name;
    const vars = {
      first_name: p.preferred_name || p.first_name, staff_name: staff, gym_name: g.name, gym_address: g.address, gym_phone: g.phone,
      intro_day: appt ? fmtDay(appt.starts_at, g.tz) : "", intro_time: appt ? fmtTime(appt.starts_at, g.tz) : "",
      book_link: introLink(g.slug, null, await gymBaseUrl(m.gym_id, g.slug)),
    };
    for (const t of tpls ?? []) {
      const body = renderTemplate(t.body, vars);
      let status: string, why = "", providerId: string | null = null, error: string | null = null;
      if (t.channel === "sms") {
        if (!p.phone) { status = "not_sent"; why = "no phone number"; }
        else if (!p.sms_opt_in) { status = "not_sent"; why = "hasn't agreed to texts"; }
        else if (!(await twilioReady(m.gym_id))) { status = "not_sent"; why = "texting isn't connected yet"; }
        else {
          // keep Twilio's message id, so a carrier rejection later (delivery receipt) shows up on this line
          const r = await twilioSend(m.gym_id, p.phone, body);
          status = r.ok ? "sent" : "failed"; providerId = r.id ?? null; error = r.ok ? null : r.error ?? null;
        }
      } else {
        if (!p.email) { status = "not_sent"; why = "no email"; }
        else if (!process.env.RESEND_API_KEY) { status = "not_sent"; why = "email isn't connected yet"; }
        else status = (await sendEmail(p.email, renderTemplate(t.subject ?? g.name, vars), emailHtml(body, `${g.name}${g.address ? ` · ${g.address}` : ""}`), m.gym_id)) ? "sent" : "failed";
      }
      if (status === "sent") sent++;
      result[t.channel] = status + (why ? `: ${why}` : "");
      await admin.from("activities").insert({
        gym_id: m.gym_id, person_id: m.person_id, kind: t.channel === "sms" ? "text" : "email", body: t.channel === "email" ? `${renderTemplate(t.subject ?? "", vars)}\n\n${body}` : body,
        direction: "out", status, provider_id: providerId, error, meta: { auto: true, template: m.template_key, ...(why ? { why } : {}) },
      });
    }
    await admin.from("scheduled_messages").update({ result }).eq("id", m.id);
  }
  return sent;
}

/** Tells the lead's owner about a new lead: push to their phone, plus text / email when connected. */
export async function alertNewLead(leadId: string) {
  const admin = supabaseAdmin();
  const { data: l } = await admin.from("leads").select("id, gym_id, source, interest, owner_user_id, intro_appointment_id, people!leads_person_id_fkey(first_name, last_name, phone)").eq("id", leadId).single();
  if (!l?.owner_user_id) return;
  const p = l.people as unknown as { first_name: string; last_name: string; phone: string | null };
  const g = await gymInfo(admin, l.gym_id, new Map());
  let intro = "";
  if (l.intro_appointment_id) {
    const { data: a } = await admin.from("appointments").select("starts_at").eq("id", l.intro_appointment_id).single();
    if (a) intro = ` Intro booked ${fmtDay(a.starts_at, g.tz)} at ${fmtTime(a.starts_at, g.tz)}.`;
  }
  const title = `New lead: ${p.first_name} ${p.last_name}`.trim();
  const body = `${l.source ?? "Lead"}${l.interest ? ` · ${l.interest}` : ""}.${intro}${intro ? "" : " Reach out now: leads go cold fast."}`;
  const url = `/admin/leads/${l.id}`;
  await sendPush(l.owner_user_id, { title, body, url });
  const { data: gu } = await admin.from("gym_users").select("email, person_id, people(phone, sms_opt_in)").eq("gym_id", l.gym_id).eq("user_id", l.owner_user_id).maybeSingle();
  const staff = gu?.people as unknown as { phone: string | null; sms_opt_in: boolean } | null;
  if (staff?.phone) await sendSms(l.gym_id, staff.phone, `${title}. ${body} ${siteUrl()}${url}`, true);
  if (gu?.email) await sendEmail(gu.email, title, emailHtml(`${body}\n\nOpen the lead: ${siteUrl()}${url}`), l.gym_id);
}

/** Applies referral rewards queued when a referred friend joined: account credit + a thank-you. */
export async function applyPendingRewards(gymId?: string) {
  const admin = supabaseAdmin();
  let q = admin.from("referral_rewards").select("id, gym_id, referrer_id, referred_id, kind, amount_cents").eq("status", "pending").limit(50);
  if (gymId) q = q.eq("gym_id", gymId);
  const { data: rows } = await q;
  let n = 0;
  for (const r of rows ?? []) {
    const { data: claimed } = await admin.from("referral_rewards").update({ status: "applied", applied_at: new Date().toISOString() }).eq("id", r.id).eq("status", "pending").select("id");
    if (!claimed?.length) continue;
    const { data: friend } = await admin.from("people").select("first_name, last_name").eq("id", r.referred_id).single();
    const friendName = friend ? `${friend.first_name} ${friend.last_name ?? ""}`.trim() : "Your friend";
    try {
      const { addAccountCredit } = await import("./billing");
      await addAccountCredit({ personId: r.referrer_id, amountCents: r.amount_cents, reason: `Referral reward: ${friendName} joined`, actor: null });
    } catch (e) {
      await admin.from("referral_rewards").update({ status: "failed", error: String((e as Error).message ?? e).slice(0, 300), applied_at: null }).eq("id", r.id);
      continue;
    }
    const reward = r.kind === "free_month" ? `a free month (${money(r.amount_cents)} credit)` : `${money(r.amount_cents)} credit`;
    await admin.from("notifications").insert({
      gym_id: r.gym_id, person_id: r.referrer_id, kind: "referral_reward", title: "Thanks for the referral! 🎉",
      body: `${friend?.first_name ?? "Your friend"} just joined, so we added ${reward} to your account. It comes off your next bill.`,
      url: "/app/refer", channels: ["push", "sms"],
    });
    await admin.from("activities").insert({ gym_id: r.gym_id, person_id: r.referrer_id, kind: "system", body: `Referral reward: ${reward} for referring ${friendName}`, meta: { type: "referral_reward" } });
    n++;
  }
  if (n) await deliverPending(gymId);
  return n;
}

/** Everything that should happen right after a lead comes in. */
export async function afterNewLead(r: { lead_id?: string; person_id?: string; created?: boolean; duplicate?: boolean; existing_member?: boolean } | null, gymId: string) {
  if (!r || r.duplicate) return;
  await deliverScheduled(gymId);
  if (r.lead_id && !r.existing_member) await alertNewLead(r.lead_id);
}

/** Every few minutes (pg_cron -> /api/cron/tick) and daily: no-shows, reminders, rewards, notifications. */
export async function crmTick() {
  const admin = supabaseAdmin();
  const { data: gyms } = await admin.from("gyms").select("id");
  const out = { gyms: 0, messages: 0, outbox: 0, rewards: 0, notifications: 0 };
  // anything stuck mid-send for 10+ minutes (a crash) goes back in the queue
  await admin.from("activities").update({ status: "queued" }).eq("status", "sending").lt("send_at", new Date(Date.now() - 600000).toISOString());
  for (const g of gyms ?? []) {
    await admin.rpc("crm_tick", { p_gym: g.id });
    out.gyms++;
  }
  out.messages = await deliverScheduled();
  out.outbox = await deliverQueued({ limit: 500 });
  out.rewards = await applyPendingRewards();
  out.notifications = await deliverPending();
  return out;
}
