"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseAdmin } from "@/lib/supabase/server";
import { friendlyStripeError, cardsReady } from "@/lib/stripe";
import { addDays } from "@/lib/billing-rules";
import { inviteSwitch, matchCopiedCards, prepareSwitch, scheduleSwitch, startTestCharge } from "@/lib/billing-switch";
import { deliverQueued } from "@/lib/messaging";
import { reportError } from "@/lib/monitor";
import { sendHealthEmail } from "@/lib/health";
import { launchTexts } from "./launch-text";
import { grantMemberLogins } from "@/lib/member-access";

export type R = { ok?: string; error?: string; url?: string } | null;

const MANUAL = ["kilo_billing_off", "email_domain", "texting", "waivers", "plans_final", "automations_reviewed", "backups", "hosting", "staff_trained", "members_told"];
const owner = () => requireContext(["owner"]);
const today = (tz: string) => new Date().toLocaleDateString("en-CA", { timeZone: tz });
const refresh = () => { revalidatePath("/admin/settings/go-live", "layout"); revalidatePath("/admin/settings/status"); };

export async function setTick(key: string, on: boolean): Promise<R> {
  const ctx = await owner();
  if (!MANUAL.includes(key)) return { error: "That item is checked automatically." };
  await supabaseAdmin().from("golive_items").upsert({ gym_id: ctx.gymId, key, done_at: on ? new Date().toISOString() : null, done_by: on ? ctx.userId : null, updated_at: new Date().toISOString() });
  refresh();
  return { ok: on ? "Ticked." : "Unticked." };
}

export async function saveSwitchDate(_: R, fd: FormData): Promise<R> {
  const ctx = await owner();
  const date = String(fd.get("switch_date") ?? "");
  const t = today(ctx.settings.contact.timezone || "America/Los_Angeles");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick a date." };
  if (date <= t) return { error: "Pick a day after today." };
  if (date > addDays(t, 120)) return { error: "Pick a day in the next four months." };
  const admin = supabaseAdmin();
  const { count } = await admin.from("billing_switch").select("membership_id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("status", "scheduled");
  if (count) return { error: `${count} membership(s) already have their first charge booked here, so the switch date is locked. Undo those in Stripe first if you really need to change it.` };
  await admin.from("golive_items").upsert({ gym_id: ctx.gymId, key: "switch_date", done_at: new Date().toISOString(), done_by: ctx.userId, detail: { date }, updated_at: new Date().toISOString() });
  refresh();
  return { ok: "Switch date saved. First charges here follow each member's Kilo bill date from then on." };
}

export async function saveKiloTotals(_: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const raw = String(fd.get("active") ?? "").trim();
  const n = raw === "" ? null : Number(raw);
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100000)) return { error: "Type a whole number." };
  await supabaseAdmin().from("golive_items").upsert({ gym_id: ctx.gymId, key: "kilo_totals", detail: n === null ? {} : { active: n }, done_at: n === null ? null : new Date().toISOString(), done_by: ctx.userId, updated_at: new Date().toISOString() });
  refresh();
  return { ok: n === null ? "Cleared." : "Saved." };
}

export async function runTestCharge(): Promise<R> {
  const ctx = await owner();
  if (!(await cardsReady(ctx.gymId))) return { error: "Connect Stripe first (Settings > Connections)." };
  try {
    return { url: await startTestCharge(ctx.gymId, ctx.email ?? null) };
  } catch (e) {
    return { error: friendlyStripeError(e) };
  }
}

// ---- Moving payments -------------------------------------------------------

export async function buildSwitchList(): Promise<R> {
  const ctx = await owner();
  const r = await prepareSwitch(ctx.gymId);
  refresh();
  return { ok: r.total === 0 ? "No memberships are billed in Kilo right now. Import the Kilo memberships file first." : `${r.total} membership(s) billed in Kilo are on the list${r.added ? ` (${r.added} new)` : ""}${r.skipped ? `. ${r.skipped} were cancelled in Kilo since and are skipped` : ""}.` };
}

export async function matchCards(notify: boolean): Promise<R> {
  const ctx = await owner();
  if (!(await cardsReady(ctx.gymId))) return { error: "Connect Stripe first." };
  const { data: sw } = await supabaseAdmin().from("golive_items").select("detail").eq("gym_id", ctx.gymId).eq("key", "switch_date").maybeSingle();
  if (!(sw?.detail as { date?: string } | null)?.date) return { error: "Set the switch date first." };
  try {
    const r = await matchCopiedCards(ctx.gymId, { notify, actor: ctx.userId, limit: 40 });
    if (notify) after(() => deliverQueued({ gymId: ctx.gymId }).then(() => undefined));
    refresh();
    const parts = [`${r.scheduled} membership(s) moved using cards already in Stripe`];
    if (r.failed) parts.push(`${r.failed} couldn't be set up (see the list)`);
    if (r.unmatched.length) parts.push(`${r.unmatched.length} people have no card in Stripe yet: send them a link`);
    if (r.remaining > 0 && r.matchedPayers >= 40) parts.push("press again to do the next batch");
    return { ok: `${parts.join(". ")}.` };
  } catch (e) {
    await reportError(e, { kind: "action", route: "go-live/matchCards" });
    return { error: friendlyStripeError(e) };
  }
}

export async function sendLinks(membershipIds?: string[]): Promise<R> {
  const ctx = await owner();
  const { data: sw } = await supabaseAdmin().from("golive_items").select("detail").eq("gym_id", ctx.gymId).eq("key", "switch_date").maybeSingle();
  if (!(sw?.detail as { date?: string } | null)?.date) return { error: "Set the switch date first, so the messages can say when the first payment is." };
  const r = await inviteSwitch(ctx.gymId, { membershipIds, actor: ctx.userId });
  if (r.messageIds.length) after(() => deliverQueued({ ids: r.messageIds }).then(() => undefined));
  refresh();
  if (!r.payers) return { error: "Nobody on the list is waiting for a link." };
  return { ok: `Links sent to ${r.payers} ${r.payers === 1 ? "person" : "people"}${r.noContact ? ` (${r.noContact} have no email or texting consent, so the front desk got a task to ask them)` : ""}. Reminders go out after 3 and 7 days.` };
}

export async function skipSwitch(membershipId: string, skip: boolean): Promise<R> {
  const ctx = await owner();
  await supabaseAdmin().from("billing_switch").update({ status: skip ? "skipped" : "waiting", error: skip ? "Skipped by the owner" : null, updated_at: new Date().toISOString() })
    .eq("gym_id", ctx.gymId).eq("membership_id", membershipId).neq("status", "scheduled");
  refresh();
  return { ok: skip ? "Skipped. They stay billed in Kilo (or however you arrange it)." : "Back on the list." };
}

export async function retrySwitch(membershipId: string): Promise<R> {
  const ctx = await owner();
  const { data } = await supabaseAdmin().from("billing_switch").select("gym_id").eq("membership_id", membershipId).single();
  if (data?.gym_id !== ctx.gymId) return { error: "Not found." };
  const r = await scheduleSwitch(membershipId, { method: "desk" });
  refresh();
  return r.ok ? { ok: `Done. First charge ${r.first}.` } : { error: r.error };
}

// ---- Status page -----------------------------------------------------------

export async function sendTestAlert(): Promise<R> {
  const ctx = await owner();
  const e = new Error(`Test alert from the Status page (${new Date().toISOString()}). Nothing is wrong.`);
  // Start fresh so a second test inside the hour still sends (real errors keep their once-an-hour limit).
  await supabaseAdmin().from("app_errors").delete().eq("kind", "test");
  const r = await reportError(e, { kind: "test", route: "status/test-alert" });
  await supabaseAdmin().from("golive_items").upsert({ gym_id: ctx.gymId, key: "alert_test", detail: { ok: r.emailed, at: new Date().toISOString() }, done_at: r.emailed ? new Date().toISOString() : null, updated_at: new Date().toISOString() });
  refresh();
  return r.emailed ? { ok: "Test alert emailed. Check your inbox (and spam, the first time)." } : { error: r.logged ? "Logged, but the email didn't go out. Is email connected (Settings > Connections)?" : "Couldn't log the test." };
}

export async function sendTestHealth(): Promise<R> {
  const ctx = await owner();
  const r = await sendHealthEmail(ctx.gymId, { test: true });
  refresh();
  return r.ok ? { ok: `Sent to ${r.to?.join(", ")}.` } : { error: r.error ?? "Couldn't send." };
}

export async function clearErrors(): Promise<R> {
  await owner();
  await supabaseAdmin().from("app_errors").delete().lt("last_at", new Date().toISOString());
  refresh();
  return { ok: "Cleared." };
}

// ---- Launch kit ------------------------------------------------------------

/** Puts the launch announcement into Marketing as a draft campaign to all members, for review before sending. */
export async function draftLaunchCampaign(channel: "email" | "sms"): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const t = launchTexts(ctx.gymName);
  const admin = supabaseAdmin();
  const { data, error } = await admin.from("campaigns").insert({
    gym_id: ctx.gymId, name: channel === "email" ? "App launch (email)" : "App launch (text)", channel,
    subject: channel === "email" ? t.emailSubject : null, body: channel === "email" ? t.email : t.text,
    filter: { status: ["active", "past_due", "frozen", "trial"] }, status: "draft", created_by: ctx.userId,
  }).select("id").single();
  if (error) return { error: error.message };
  return { ok: "Draft saved in Marketing > Campaigns. Review the audience and send it from there.", url: `/admin/marketing/campaigns/${data.id}` };
}

/** Creates app logins for every current member (nothing is emailed), so the launch message can just say "sign in with your email". */
export async function grantLogins(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const r = await grantMemberLogins(ctx.gymId, 100);
  refresh();
  const parts = [`${r.created} member${r.created === 1 ? "" : "s"} can now sign in with their email`];
  if (r.shared.length) parts.push(`${r.shared.length} share an email with someone already signed up (${r.shared.slice(0, 5).join(", ")}${r.shared.length > 5 ? "…" : ""}): put them in a household, or give them their own email`);
  if (r.failed.length) parts.push(`${r.failed.length} couldn't be set up (${r.failed.slice(0, 5).join(", ")})`);
  if (r.left - r.shared.length > 0) parts.push("press again for the next batch");
  return { ok: `${parts.join(". ")}.` };
}
