import "server-only";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "./supabase/server";
import { resendSend, emailConfigured } from "./email";
import { gymTwilio } from "./sms";
import { getStripe, gymStripe, stripeMode } from "./stripe";
import { siteUrl } from "./site";

type Admin = ReturnType<typeof supabaseAdmin>;

/** Who gets error alerts: ALERT_EMAIL if set, otherwise every gym owner's login email. */
export async function alertRecipients(admin: Admin = supabaseAdmin(), gymId?: string): Promise<string[]> {
  const env = (process.env.ALERT_EMAIL ?? "").split(",").map((s) => s.trim()).filter((s) => s.includes("@"));
  if (env.length && !gymId) return env;
  let q = admin.from("gym_users").select("email, user_id").eq("role", "owner");
  if (gymId) q = q.eq("gym_id", gymId);
  const { data } = await q;
  const out = new Set<string>(gymId ? [] : env);
  for (const r of data ?? []) {
    let email = r.email as string | null;
    if (!email && r.user_id) email = (await admin.auth.admin.getUserById(r.user_id)).data.user?.email ?? null;
    if (email) out.add(email.toLowerCase());
  }
  return [...out];
}

// Next uses thrown errors for redirects and 404s; those aren't problems.
const IGNORE = /NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING/;

/**
 * Logs a server error (grouped by message and route) and emails the owner. The same error emails
 * at most once an hour, and no more than 10 alert emails go out in any hour.
 */
export async function reportError(e: unknown, where: { kind?: string; path?: string; route?: string } = {}) {
  try {
    const message = e instanceof Error ? e.message : String(e);
    if (IGNORE.test(message)) return { logged: false, emailed: false };
    const digest = typeof e === "object" && e !== null && "digest" in e ? String((e as { digest: unknown }).digest) : null;
    const norm = message.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "<id>").replace(/\d+/g, "#").slice(0, 300);
    const fp = createHash("sha256").update(`${where.kind ?? "request"}|${where.route ?? where.path ?? ""}|${norm}`).digest("hex").slice(0, 32);
    const admin = supabaseAdmin();
    const { data: shouldEmail, error } = await admin.rpc("log_app_error", {
      p_fp: fp, p_kind: where.kind ?? "request", p_msg: message, p_path: where.path ?? null, p_route: where.route ?? null, p_digest: digest,
    });
    if (error || !shouldEmail) return { logged: !error, emailed: false };
    // log_app_error marked it as emailed; undo that if nothing actually goes out, so the next one tries again.
    const unmark = () => admin.from("app_errors").update({ emailed_at: null }).eq("fingerprint", fp);
    const to = await alertRecipients(admin);
    if (!to.length || !emailConfigured()) { await unmark(); return { logged: true, emailed: false }; }
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#18181b">
      <p><b>Something went wrong in your gym app.</b> Members or staff may have seen an error page.</p>
      <p style="background:#f4f4f5;border-radius:8px;padding:10px 12px;font-family:ui-monospace,monospace;font-size:13px">${esc(message.slice(0, 600))}</p>
      <p>Where: ${esc(where.path || where.route || where.kind || "server")}</p>
      <p>You won't get another email about this same error for an hour. Every error is listed on the <a href="${siteUrl()}/admin/settings/status">Status page</a>. If it keeps happening, send the text above to whoever looks after the app.</p></div>`;
    let sent = 0;
    for (const addr of to) if ((await resendSend({ to: addr, subject: `App error: ${message.slice(0, 70)}`, html, fromName: "Gym app alerts" })).ok) sent++;
    if (!sent) await unmark();
    return { logged: true, emailed: sent > 0 };
  } catch {
    return { logged: false, emailed: false }; // never let error reporting cause another error
  }
}

/** Wraps a nightly job so its last run (and any failure) shows on the Status page. */
export async function runJob<T>(job: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  const admin = supabaseAdmin();
  const started = new Date().toISOString();
  await admin.from("cron_runs").upsert({ job, started_at: started, finished_at: null, ok: null });
  try {
    const out = await fn();
    await admin.from("cron_runs").upsert({ job, started_at: started, finished_at: new Date().toISOString(), ok: true, detail: (out ?? null) as object | null });
    return out;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await admin.from("cron_runs").upsert({ job, started_at: started, finished_at: new Date().toISOString(), ok: false, detail: { error: message } });
    await reportError(e, { kind: "cron", route: job });
    return { error: message };
  }
}

export type Check = { key: string; label: string; state: "ok" | "warn" | "down" | "off"; detail: string; at?: string | null };

/** Live checks for the Status page and go-live checklist. Each one is quick and read-only. */
export async function serviceChecks(gymId: string): Promise<Check[]> {
  const admin = supabaseAdmin();
  const out: Check[] = [];
  const since = (iso: string | null | undefined) => iso ?? null;

  // Database
  const t0 = Date.now();
  const { error: dbErr } = await admin.from("gyms").select("id").eq("id", gymId).single();
  out.push({ key: "database", label: "Database", state: dbErr ? "down" : "ok", detail: dbErr ? dbErr.message : `Answering in ${Date.now() - t0} ms` });

  // Stripe
  const stripe = getStripe();
  const gs = await gymStripe(gymId);
  if (!stripe) out.push({ key: "stripe", label: "Card payments (Stripe)", state: "off", detail: "Not connected yet." });
  else if (!gs.direct) {
    // the gym's own Stripe account (Connect): its status, not the platform's
    if (!gs.account) out.push({ key: "stripe", label: "Card payments (Stripe)", state: "off", detail: "Not connected yet. The owner connects Stripe in Settings > Connections." });
    else if (!gs.ready) out.push({ key: "stripe", label: "Card payments (Stripe)", state: "warn", detail: gs.due.length ? `Stripe needs: ${gs.due.slice(0, 3).join("; ")}` : "Stripe is still checking the account." });
    else {
      try {
        await stripe.balance.retrieve({}, { stripeAccount: gs.account });
        out.push({ key: "stripe", label: "Card payments (Stripe)", state: stripeMode() === "live" ? "ok" : "warn", detail: `${stripeMode() === "live" ? "Live mode" : "Test mode"}. Your own Stripe account${gs.name ? ` (${gs.name})` : ""} is taking card payments.` });
      } catch (e) {
        out.push({ key: "stripe", label: "Card payments (Stripe)", state: "down", detail: `Stripe didn't answer for your account: ${(e as Error).message}` });
      }
    }
  } else {
    try {
      await stripe.balance.retrieve();
      const { data: ev } = await admin.from("stripe_events").select("received_at, error").order("received_at", { ascending: false }).limit(1).maybeSingle();
      const { count: evErr } = await admin.from("stripe_events").select("id", { count: "exact", head: true }).not("error", "is", null).not("error", "like", "ignored:%").gte("received_at", new Date(Date.now() - 86_400_000).toISOString());
      const mode = stripeMode();
      out.push({
        key: "stripe", label: "Card payments (Stripe)",
        state: evErr ? "warn" : mode === "live" ? "ok" : "warn",
        detail: `${mode === "live" ? "Live mode" : "Test mode"}. Stripe is answering. ${ev ? "Last update from Stripe received" : "No updates from Stripe received yet."}${evErr ? ` ${evErr} update(s) in the last day hit an error.` : ""}`,
        at: since(ev?.received_at),
      });
    } catch (e) {
      out.push({ key: "stripe", label: "Card payments (Stripe)", state: "down", detail: `Stripe didn't answer: ${(e as Error).message}` });
    }
  }

  // Email + texting: configured, and how the last real sends went
  const lastSend = async (kind: "email" | "text") => {
    const { data: ok } = await admin.from("activities").select("created_at").eq("gym_id", gymId).eq("kind", kind).eq("status", "sent").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const { count: failed } = await admin.from("activities").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("kind", kind).eq("status", "failed").gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
    return { lastOk: ok?.created_at ?? null, failed: failed ?? 0 };
  };
  if (!emailConfigured()) out.push({ key: "email", label: "Email (Resend)", state: "off", detail: "Not connected yet. Emails are saved as \"not sent\"." });
  else {
    const s = await lastSend("email");
    out.push({ key: "email", label: "Email (Resend)", state: s.failed ? "warn" : "ok", detail: `${s.lastOk ? "Last email sent" : "Connected; nothing sent yet."}${s.failed ? ` ${s.failed} failed in the last day.` : ""}`, at: s.lastOk });
  }
  const tw = await gymTwilio(gymId);
  if (!tw.creds) out.push({ key: "texting", label: "Texting (Twilio)", state: "off", detail: `Not connected yet${tw.own ? " (connect your own Twilio in Settings > Connections)" : ""}. Texts are saved as "not sent".` });
  else {
    const s = await lastSend("text");
    out.push({ key: "texting", label: "Texting (Twilio)", state: s.failed ? "warn" : "ok", detail: `${s.lastOk ? "Last text sent" : "Connected; nothing sent yet."}${s.failed ? ` ${s.failed} failed in the last day.` : ""}`, at: s.lastOk });
  }

  // Nightly jobs
  const { data: daily } = await admin.from("cron_runs").select("*").eq("job", "daily").maybeSingle();
  const age = daily?.finished_at ? Date.now() - new Date(daily.finished_at).getTime() : null;
  out.push({
    key: "cron", label: "Nightly jobs (billing, reminders, Xero)",
    state: !daily ? "warn" : daily.ok === false ? "down" : age !== null && age > 30 * 3600_000 ? "warn" : "ok",
    detail: !daily ? "Hasn't run yet. It runs every night at 4 AM Pacific." : daily.ok === false ? `Last run failed: ${(daily.detail as { error?: string })?.error ?? "unknown error"}` : age !== null && age > 30 * 3600_000 ? "Hasn't run in over a day." : "Last run finished",
    at: daily?.finished_at ?? null,
  });

  const { data: tick } = await admin.from("cron_runs").select("*").eq("job", "tick").maybeSingle();
  const tickAge = tick?.finished_at ? Date.now() - new Date(tick.finished_at).getTime() : null;
  out.push({
    key: "tick", label: "Every-5-minute jobs (reminders, messages, no-shows)",
    state: !tick ? "warn" : tick.ok === false ? "down" : tickAge !== null && tickAge > 30 * 60_000 ? "warn" : "ok",
    detail: !tick ? "Hasn't run yet." : tick.ok === false ? `Last run failed: ${(tick.detail as { error?: string })?.error ?? "unknown error"}` : tickAge !== null && tickAge > 30 * 60_000 ? "Hasn't run in over 30 minutes." : "Last run finished",
    at: tick?.finished_at ?? null,
  });

  // Errors in the last day
  const { data: errs } = await admin.from("app_errors").select("count, last_at").gte("last_at", new Date(Date.now() - 86_400_000).toISOString());
  const n = (errs ?? []).reduce((s, r) => s + (r.count as number), 0);
  out.push({ key: "errors", label: "Errors in the last 24 hours", state: n === 0 ? "ok" : n < 10 ? "warn" : "down", detail: n === 0 ? "None." : `${n} error${n === 1 ? "" : "s"} (${errs!.length} kind${errs!.length === 1 ? "" : "s"}). See the list below.` });
  return out;
}
