import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { resendSend, emailConfigured } from "./email";
import { alertRecipients } from "./monitor";
import { siteUrl } from "./site";
import { money } from "./utils";
import { isoDow } from "./time";

export type Health = {
  from: string; to: string; paying: number; paying_week_ago: number; revenue: number; revenue_prev: number;
  failed: { count: number; cents: number }; at_risk: number; new_leads: number; joined: number; cancelled: number; kilo_billed: number;
};

const md = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function healthEmail(gymName: string, h: Health) {
  const site = siteUrl();
  const diff = h.paying - h.paying_week_ago;
  const pct = h.revenue_prev > 0 ? Math.round(((h.revenue - h.revenue_prev) / h.revenue_prev) * 100) : null;
  const arrow = (n: number) => (n > 0 ? `▲ ${n}` : n < 0 ? `▼ ${Math.abs(n)}` : "no change");
  const row = (label: string, value: string, note: string, href: string, warn = false) =>
    `<tr><td style="padding:12px 0;border-bottom:1px solid #e4e4e7"><a href="${site}${href}" style="color:#18181b;text-decoration:none"><div style="font-size:13px;color:#71717a">${label}</div><div style="font-size:22px;font-weight:700;${warn ? "color:#b91c1c" : ""}">${value}</div><div style="font-size:13px;color:#52525b">${note}</div></a></td></tr>`;
  const rows = [
    row("Paying members", String(h.paying), `${arrow(diff)} vs a week ago (${h.paying_week_ago})`, "/admin/reports/memberships"),
    row("Money collected", money(h.revenue), `${pct === null ? "nothing the week before" : `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs the week before (${money(h.revenue_prev)})`}`, "/admin/billing"),
    row("Failed payments", String(h.failed.count), h.failed.count ? `${money(h.failed.cents)} still to collect; members got the update-card link` : "All payments went through", "/admin/billing", h.failed.count > 0),
    row("Members at risk", String(h.at_risk), "Attendance dropped off; worth a personal message", "/admin/people?risk=yellow,red&status=active,past_due,trial", h.at_risk > 10),
    row("New leads", String(h.new_leads), `${h.joined} joined and ${h.cancelled} cancelled this week`, "/admin/leads"),
    ...(h.kilo_billed > 0 ? [row("Still billed in Kilo", String(h.kilo_billed), "Members who haven't moved their card over yet", "/admin/settings/go-live/payments", true)] : []),
  ].join("");
  const subject = `${gymName} weekly health: ${h.paying} paying members (${diff >= 0 ? "+" : ""}${diff})`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;color:#18181b">
    <h2 style="margin:0 0 4px">How ${gymName} did this week</h2>
    <p style="margin:0 0 8px;color:#71717a;font-size:14px">${md(h.from)} to ${md(h.to)}. Tap any number to see the details.</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="font-size:13px;color:#71717a;margin-top:16px">Sent every Monday morning to the owner. <a href="${site}/admin">Open the dashboard</a>.</p></div>`;
  const text = `How ${gymName} did this week (${md(h.from)} to ${md(h.to)})\nPaying members: ${h.paying} (${arrow(diff)})\nMoney collected: ${money(h.revenue)} (week before ${money(h.revenue_prev)})\nFailed payments: ${h.failed.count}\nMembers at risk: ${h.at_risk}\nNew leads: ${h.new_leads}\n${site}/admin`;
  return { subject, html, text };
}

/** Builds and emails the weekly health report to the gym's owners. A test send doesn't count as the weekly one. */
export async function sendHealthEmail(gymId: string, o: { test?: boolean } = {}) {
  const admin = supabaseAdmin();
  const { data: h, error } = await admin.rpc("health_metrics", { p_gym: gymId });
  if (error || !h) return { ok: false, error: error?.message ?? "Couldn't work out the numbers." };
  const metrics = h as Health;
  const [{ data: g }, { data: s }] = await Promise.all([
    admin.from("gyms").select("name").eq("id", gymId).single(),
    admin.from("gym_settings").select("brand").eq("gym_id", gymId).single(),
  ]);
  const name = ((s?.brand as { name?: string } | null)?.name) || g?.name || "Your gym";
  const to = await alertRecipients(admin, gymId);
  const msg = healthEmail(name, metrics);
  let err: string | null = null;
  if (!emailConfigured()) err = "Email isn't connected yet (Settings > Connections).";
  else if (!to.length) err = "No owner email on file.";
  else {
    for (const addr of to) {
      const r = await resendSend({ to: addr, subject: o.test ? `[Test] ${msg.subject}` : msg.subject, html: msg.html, text: msg.text, fromName: name });
      if (!r.ok) err = r.error ?? "Send failed";
    }
  }
  await admin.from("health_reports").upsert({
    gym_id: gymId, week_start: metrics.from, is_test: !!o.test, sent_at: err ? null : new Date().toISOString(), recipients: to, metrics, error: err,
  });
  return { ok: !err, error: err, to, metrics };
}

/** Nightly: on Monday (gym time) send last week's report once. */
export async function weeklyHealth() {
  const admin = supabaseAdmin();
  const { data: gyms } = await admin.from("gyms").select("id, gym_settings(contact)");
  let sent = 0;
  for (const g of gyms ?? []) {
    const tz = ((g.gym_settings as unknown as { contact: { timezone?: string } | null } | null)?.contact?.timezone) || "America/Los_Angeles";
    const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
    if (isoDow(today) !== 1) continue;
    const from = new Date(`${today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 7);
    const { data: done } = await admin.from("health_reports").select("sent_at").eq("gym_id", g.id).eq("week_start", from.toISOString().slice(0, 10)).eq("is_test", false).maybeSingle();
    if (done?.sent_at) continue;
    const r = await sendHealthEmail(g.id);
    if (r.ok) sent++;
  }
  return { sent };
}
