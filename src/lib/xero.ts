import "server-only";
import crypto from "node:crypto";
import { supabaseAdmin } from "./supabase/server";
import { siteUrl } from "./site";
import { journalLines, xeroCodes, type DayTotals, type JournalLine, type XeroCodes } from "./reports";

/**
 * Xero live sync. Each gym connects its own Xero organisation (OAuth 2.0, our Xero "web app").
 * Every night, each finished day of money in becomes one manual journal in Xero, the same lines as the
 * "Xero journal" download. A day that changes later (a refund, a late cash entry) updates its journal
 * instead of adding a second one.
 */

const LOGIN = () => (process.env.XERO_LOGIN_URL || "https://login.xero.com").replace(/\/$/, "");
const IDENTITY = () => (process.env.XERO_IDENTITY_URL || "https://identity.xero.com").replace(/\/$/, "");
const API = () => (process.env.XERO_API_URL || "https://api.xero.com").replace(/\/$/, "");
// Granular scopes (Xero apps created after 2 March 2026 can't use accounting.transactions).
export const XERO_SCOPES = "openid profile email offline_access accounting.manualjournals accounting.settings.read";
const RECHECK_DAYS = 45;    // days this far back are re-checked for late changes every night
const MAX_PER_RUN = 120;    // journals per run (Xero allows 60 calls a minute, 1,000 a day on the free plan)
const BATCH = 25;           // journals per API call
const MAX_ATTEMPTS = 5;     // nightly retries for a day Xero keeps refusing (Sync now always retries)

export type XeroAccount = { code: string; name: string; type: string; class: string };
export type XeroConn = {
  gym_id: string; tenant_id: string; tenant_name: string | null; connection_id: string | null; token_enc: string; expires_at: string;
  status: "connected" | "needs_reconnect"; last_error: string | null; last_sync_at: string | null; accounts: XeroAccount[]; accounts_at: string | null;
};
export type SyncResult = { ok: boolean; sent: number; updated: number; failed: number; empty: number; left: number; message: string };

export class XeroError extends Error {
  constructor(message: string, public status = 0, public reconnect = false) { super(message); }
}

export function xeroConfigured() {
  return !!(process.env.XERO_CLIENT_ID && process.env.XERO_CLIENT_SECRET);
}
export function xeroRedirectUri() {
  return `${siteUrl()}/api/xero/callback`;
}
export function xeroAuthorizeUrl(state: string) {
  const q = new URLSearchParams({ response_type: "code", client_id: process.env.XERO_CLIENT_ID!, redirect_uri: xeroRedirectUri(), scope: XERO_SCOPES, state });
  return `${LOGIN()}/identity/connect/authorize?${q}`;
}

/* ---------- token storage (AES-256-GCM, key from a server-only secret) ---------- */
function key() {
  return crypto.createHash("sha256").update("gymos-xero-tokens:" + (process.env.XERO_TOKEN_KEY || process.env.XERO_CLIENT_SECRET || "")).digest();
}
type Tokens = { access_token: string; refresh_token: string };
function seal(t: Tokens) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(t), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
function unseal(s: string): Tokens {
  const b = Buffer.from(s, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
}

async function tokenRequest(body: Record<string, string>) {
  const auth = Buffer.from(`${process.env.XERO_CLIENT_ID}:${process.env.XERO_CLIENT_SECRET}`).toString("base64");
  const r = await fetch(`${IDENTITY()}/connect/token`, {
    method: "POST", cache: "no-store",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const bad = j.error === "invalid_grant" || j.error === "unauthorized_client";
    throw new XeroError(bad ? "Xero needs you to connect again (the sign-in expired or was removed)." : `Xero sign-in failed (${j.error || r.status}).`, r.status, bad);
  }
  return j as { access_token: string; refresh_token: string; expires_in: number; scope?: string };
}

function jwtClaims(token: string): Record<string, unknown> {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")); } catch { return {}; }
}

async function loadConn(gymId: string): Promise<XeroConn | null> {
  const { data } = await supabaseAdmin().from("xero_connections").select("*").eq("gym_id", gymId).maybeSingle();
  return (data as XeroConn) ?? null;
}

/** A working access token, refreshing it (and saving the new refresh token) when it is about to expire. */
async function accessToken(conn: XeroConn, force = false): Promise<string> {
  const t = unseal(conn.token_enc);
  if (!force && new Date(conn.expires_at).getTime() - Date.now() > 120_000) return t.access_token;
  try {
    const n = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token });
    const fresh = { token_enc: seal({ access_token: n.access_token, refresh_token: n.refresh_token }), expires_at: new Date(Date.now() + (n.expires_in ?? 1800) * 1000).toISOString(), updated_at: new Date().toISOString() };
    await supabaseAdmin().from("xero_connections").update(fresh).eq("gym_id", conn.gym_id);
    Object.assign(conn, fresh);
    return n.access_token;
  } catch (e) {
    if (e instanceof XeroError && e.reconnect) {
      await supabaseAdmin().from("xero_connections").update({ status: "needs_reconnect", last_error: e.message, updated_at: new Date().toISOString() }).eq("gym_id", conn.gym_id);
      conn.status = "needs_reconnect";
    }
    throw e;
  }
}

async function xeroApi<T>(conn: XeroConn, path: string, init: RequestInit & { idempotencyKey?: string } = {}, retried = false): Promise<T> {
  const token = await accessToken(conn, retried);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, "xero-tenant-id": conn.tenant_id, accept: "application/json" };
  if (init.body) headers["content-type"] = "application/json";
  if (init.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;
  const r = await fetch(`${API()}${path}`, { ...init, headers, cache: "no-store" });
  if (r.status === 401 && !retried) return xeroApi(conn, path, init, true);
  if (r.status === 429) throw new XeroError(`Xero asked us to slow down. It will try again${r.headers.get("retry-after") ? ` in ${r.headers.get("retry-after")} seconds` : " later"}.`, 429);
  if (r.status === 403) throw new XeroError("Xero refused access to this organisation. Connect Xero again and allow access.", 403, true);
  const text = await r.text();
  let j: unknown = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok && r.status !== 400) throw new XeroError(`Xero error ${r.status}${(j as { Detail?: string })?.Detail ? `: ${(j as { Detail: string }).Detail}` : ""}`, r.status);
  if (r.status === 400 && !(j as { ManualJournals?: unknown })?.ManualJournals) {
    const msg = (j as { Elements?: { ValidationErrors?: { Message: string }[] }[]; Message?: string })?.Elements?.[0]?.ValidationErrors?.map((v) => v.Message).join(" ") || (j as { Message?: string })?.Message || "Xero refused the request.";
    throw new XeroError(msg, 400);
  }
  return j as T;
}

/* ---------- connect / disconnect ---------- */

/** Finish the OAuth sign-in: save the organisation the owner picked, read its chart of accounts. */
export async function completeConnect(gymId: string, userId: string, code: string) {
  const tok = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: xeroRedirectUri() });
  const r = await fetch(`${API()}/connections`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/json" }, cache: "no-store" });
  const conns = ((await r.json().catch(() => [])) as { id: string; tenantId: string; tenantType: string; tenantName: string; authEventId?: string; updatedDateUtc?: string }[]) ?? [];
  const orgs = conns.filter((c) => c.tenantType === "ORGANISATION");
  const ev = jwtClaims(tok.access_token).authentication_event_id;
  const pick = orgs.find((c) => ev && c.authEventId === ev) ?? orgs.sort((a, b) => String(b.updatedDateUtc ?? "").localeCompare(String(a.updatedDateUtc ?? "")))[0];
  if (!pick) throw new XeroError("No Xero organisation was picked. Try again and choose your business.");
  const admin = supabaseAdmin();
  const row = {
    gym_id: gymId, tenant_id: pick.tenantId, tenant_name: pick.tenantName, connection_id: pick.id,
    token_enc: seal({ access_token: tok.access_token, refresh_token: tok.refresh_token }),
    expires_at: new Date(Date.now() + (tok.expires_in ?? 1800) * 1000).toISOString(), scopes: tok.scope ?? XERO_SCOPES,
    status: "connected", last_error: null, connected_by: userId, connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("xero_connections").upsert(row);
  if (error) throw new XeroError(error.message);

  // Settings: start sending from today unless a start day was already picked; journals start as drafts.
  const { data: st } = await admin.from("gym_settings").select("rules, contact").eq("gym_id", gymId).single();
  const rules = { ...((st?.rules as Record<string, unknown>) ?? {}) };
  const tz = (st?.contact as { timezone?: string } | null)?.timezone || "America/Los_Angeles";
  if (rules.xero_tenant_id && rules.xero_tenant_id !== pick.tenantId) {
    // A different Xero organisation: its journals are new, so forget what was sent to the old one.
    await admin.from("xero_sync_days").delete().eq("gym_id", gymId);
  }
  rules.xero_tenant_id = pick.tenantId;
  if (!rules.xero_sync_from) rules.xero_sync_from = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  if (!rules.xero_post_status) rules.xero_post_status = "DRAFT";
  if (rules.xero_auto_sync === undefined) rules.xero_auto_sync = true;
  await admin.from("gym_settings").update({ rules }).eq("gym_id", gymId);

  const conn = await loadConn(gymId);
  if (conn) await refreshAccounts(conn).catch(() => null);
  return pick.tenantName;
}

export async function refreshAccounts(connOrGym: XeroConn | string) {
  const conn = typeof connOrGym === "string" ? await loadConn(connOrGym) : connOrGym;
  if (!conn) throw new XeroError("Xero isn't connected.");
  const j = await xeroApi<{ Accounts: { Code?: string; Name: string; Type: string; Class: string; Status: string }[] }>(conn, "/api.xro/2.0/Accounts");
  const accounts: XeroAccount[] = (j?.Accounts ?? [])
    .filter((a) => a.Status === "ACTIVE" && a.Code)
    .map((a) => ({ code: String(a.Code), name: a.Name, type: a.Type, class: a.Class }))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  await supabaseAdmin().from("xero_connections").update({ accounts, accounts_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("gym_id", conn.gym_id);
  return accounts;
}

export async function disconnectXero(gymId: string) {
  const conn = await loadConn(gymId);
  if (!conn) return;
  try {
    const t = unseal(conn.token_enc);
    const auth = Buffer.from(`${process.env.XERO_CLIENT_ID}:${process.env.XERO_CLIENT_SECRET}`).toString("base64");
    if (conn.connection_id) {
      const token = await accessToken(conn).catch(() => null);
      if (token) await fetch(`${API()}/connections/${conn.connection_id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
    }
    await fetch(`${IDENTITY()}/connect/revocation`, {
      method: "POST", cache: "no-store",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: unseal(conn.token_enc).refresh_token || t.refresh_token }),
    }).catch(() => null);
  } catch { /* still remove it on our side */ }
  await supabaseAdmin().from("xero_connections").delete().eq("gym_id", gymId);
}

/* ---------- sync ---------- */

/** Problems with the account mapping, checked against the cached Xero chart of accounts. */
export function mappingProblems(codes: XeroCodes, accounts: XeroAccount[]) {
  if (!accounts.length) return [];
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const names: [keyof XeroCodes, string][] = [["sales", "Membership and class sales"], ["store", "Store sales"], ["refunds", "Refunds"], ["fees", "Stripe fees"], ["clearing", "Stripe clearing"], ["cash", "Cash and checks"]];
  const out: string[] = [];
  for (const [k, label] of names) {
    const a = byCode.get(codes[k]);
    if (!a) out.push(`${label}: account ${codes[k]} isn't in your Xero chart of accounts.`);
    else if (a.type === "BANK") out.push(`${label}: ${a.code} ${a.name} is a bank account, and Xero doesn't allow bank accounts in manual journals. Use a clearing account instead.`);
  }
  return out;
}

function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const fingerprintOf = (lines: JournalLine[]) => (lines.length ? crypto.createHash("sha1").update(JSON.stringify(lines)).digest("hex") : "empty");

type Work = { day: string; lines: JournalLine[]; fp: string; journalId: string | null; total: number; attempts: number; void?: boolean; sentStatus?: string };
type ManualJournalOut = { ManualJournalID?: string; Status?: string; StatusAttributeString?: string; ValidationErrors?: { Message: string }[] };

/**
 * Send every finished day from the start day up to yesterday that Xero doesn't have yet, and update days
 * from the last 45 that changed since they were sent. `manual` (Sync now) also retries days Xero refused.
 */
export async function syncGym(gymId: string, opts: { manual?: boolean } = {}): Promise<SyncResult> {
  const res: SyncResult = { ok: true, sent: 0, updated: 0, failed: 0, empty: 0, left: 0, message: "" };
  const admin = supabaseAdmin();
  const conn = await loadConn(gymId);
  if (!conn) return { ...res, ok: false, message: "Xero isn't connected." };
  if (conn.status === "needs_reconnect") return { ...res, ok: false, message: conn.last_error || "Connect Xero again." };
  const { data: st } = await admin.from("gym_settings").select("rules, contact, brand").eq("gym_id", gymId).single();
  const { data: gym } = await admin.from("gyms").select("name").eq("id", gymId).single();
  const rules = (st?.rules as Record<string, unknown>) ?? {};
  const tz = (st?.contact as { timezone?: string } | null)?.timezone || "America/Los_Angeles";
  const gymName = (st?.brand as { name?: string } | null)?.name || gym?.name || "Gym";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const yesterday = addDays(today, -1);
  const from = String(rules.xero_sync_from || today);
  const codes = xeroCodes(rules);
  const postStatus = rules.xero_post_status === "POSTED" ? "POSTED" : "DRAFT";

  const finish = async (r: SyncResult) => {
    await admin.from("xero_connections").update({ last_sync_at: new Date().toISOString(), last_error: r.ok ? null : r.message, updated_at: new Date().toISOString() }).eq("gym_id", gymId);
    return r;
  };
  const problems = mappingProblems(codes, conn.accounts ?? []);
  if (problems.length) return finish({ ...res, ok: false, message: `Nothing was sent. ${problems.join(" ")} Fix it in Settings > Xero.` });
  if (from > yesterday) return finish({ ...res, message: `Nothing to send yet. The first day sent will be ${from}, the morning after it ends.` });

  const [{ data: totals, error: tErr }, { data: done }] = await Promise.all([
    admin.rpc("xero_day_totals", { p_gym: gymId, p_from: from, p_to: yesterday }),
    admin.from("xero_sync_days").select("day, status, journal_id, fingerprint, attempts, lines").eq("gym_id", gymId).gte("day", from).lte("day", yesterday),
  ]);
  if (tErr) return finish({ ...res, ok: false, message: tErr.message });
  const byDay = new Map(((totals as DayTotals[]) ?? []).map((t) => [String(t.day).slice(0, 10), t]));
  const prev = new Map((done ?? []).map((d) => [String(d.day), d as { status: string; journal_id: string | null; fingerprint: string | null; attempts: number; lines: { status?: string } | null }]));
  const recheckFrom = addDays(yesterday, -RECHECK_DAYS);

  const work: Work[] = [];
  const empties: { gym_id: string; day: string; status: string; total_cents: number; fingerprint: string; synced_at: string }[] = [];
  for (let day = from; day <= yesterday; day = addDays(day, 1)) {
    const t = byDay.get(day);
    const lines = t ? journalLines(t, codes) : [];
    const fp = fingerprintOf(lines);
    const p = prev.get(day);
    if (p && p.fingerprint === fp && p.status !== "failed") continue;                       // Xero already has it
    if (p && p.status === "synced" && day < recheckFrom) continue;                          // old days are left alone
    if (p && p.status === "failed" && p.attempts >= MAX_ATTEMPTS && !opts.manual) continue;  // stop retrying every night
    if (!lines.length) {
      if (p?.journal_id && p.status === "synced") work.push({ day, lines, fp, journalId: p.journal_id, total: 0, attempts: (p.attempts ?? 0) + 1, void: true, sentStatus: p.lines?.status });
      else empties.push({ gym_id: gymId, day, status: "empty", total_cents: 0, fingerprint: "empty", synced_at: new Date().toISOString() });
      continue;
    }
    work.push({ day, lines, fp, journalId: p?.journal_id ?? null, total: Number(t?.stripe ?? 0) + Number(t?.other ?? 0), attempts: (p?.attempts ?? 0) + 1 });
  }
  if (empties.length) { await admin.from("xero_sync_days").upsert(empties); res.empty = empties.length; }
  res.left = Math.max(0, work.length - MAX_PER_RUN);
  const todo = work.slice(0, MAX_PER_RUN);
  const site = siteUrl();
  const platform = process.env.NEXT_PUBLIC_PLATFORM_NAME || "GymOS";

  for (let i = 0; i < todo.length; i += BATCH) {
    const chunk = todo.slice(i, i + BATCH);
    const body = {
      ManualJournals: chunk.map((w) => {
        const [y, m, d] = w.day.split("-");
        if (w.void) return { ManualJournalID: w.journalId, Status: w.sentStatus === "POSTED" ? "VOIDED" : "DELETED" };
        return {
          ...(w.journalId ? { ManualJournalID: w.journalId } : { Status: postStatus }),
          Narration: `${gymName} daily summary ${m}/${d}/${y} (from ${platform})`,
          Date: w.day,
          LineAmountTypes: "NoTax",
          ...(site.startsWith("https://") ? { Url: `${site}/admin/reports/accounting?from=${w.day}&to=${w.day}` } : {}),
          JournalLines: w.lines.map((l) => ({ LineAmount: Number((l.cents / 100).toFixed(2)), AccountCode: l.code, Description: l.description })),
        };
      }),
    };
    const idem = crypto.createHash("sha256").update(`${gymId}:${JSON.stringify(body)}`).digest("hex");
    let out: ManualJournalOut[] = [];
    let callError: string | null = null;
    try {
      const j = await xeroApi<{ ManualJournals?: ManualJournalOut[] }>(conn, "/api.xro/2.0/ManualJournals?summarizeErrors=false", { method: "POST", body: JSON.stringify(body), idempotencyKey: idem });
      out = j?.ManualJournals ?? [];
    } catch (e) {
      callError = e instanceof Error ? e.message : String(e);
    }
    const rows = chunk.map((w, k) => {
      const o = out[k];
      const err = callError ?? (o?.StatusAttributeString === "ERROR" || !o?.ManualJournalID ? (o?.ValidationErrors?.map((v) => v.Message).join(" ") || "Xero didn't accept it.") : null);
      const base = { gym_id: gymId, day: w.day, attempts: w.attempts, synced_at: new Date().toISOString() };
      if (err) { res.failed++; return { ...base, status: "failed", journal_id: w.journalId, total_cents: w.total, fingerprint: null, lines: { status: w.sentStatus ?? postStatus, lines: w.lines }, error: err }; }
      if (w.void) { res.updated++; return { ...base, status: "voided", journal_id: w.journalId, total_cents: 0, fingerprint: "empty", lines: { status: o?.Status, lines: [] }, error: null }; }
      if (w.journalId) res.updated++; else res.sent++;
      return { ...base, status: "synced", journal_id: o!.ManualJournalID!, total_cents: w.total, fingerprint: w.fp, lines: { status: o?.Status ?? postStatus, lines: w.lines }, error: null };
    });
    await admin.from("xero_sync_days").upsert(rows);
    if (callError && (conn.status as string) === "needs_reconnect") break;
    if (callError?.includes("slow down")) break;
  }

  const parts = [res.sent && `${res.sent} new day${res.sent === 1 ? "" : "s"} sent`, res.updated && `${res.updated} updated`, res.failed && `${res.failed} couldn't be sent`].filter(Boolean);
  res.ok = res.failed === 0;
  res.message = parts.length ? `${parts.join(", ")}.${res.left ? ` ${res.left} more will go on the next run.` : ""}` : "Xero is up to date.";
  return finish(res);
}

/** Nightly: every connected gym with automatic sending on. */
export async function syncAllXero() {
  if (!xeroConfigured()) return { gyms: 0 };
  const admin = supabaseAdmin();
  const { data } = await admin.from("xero_connections").select("gym_id, status");
  let gyms = 0, sent = 0, failed = 0;
  for (const c of data ?? []) {
    if (c.status !== "connected") continue;
    const { data: st } = await admin.from("gym_settings").select("rules").eq("gym_id", c.gym_id).single();
    if ((st?.rules as Record<string, unknown> | null)?.xero_auto_sync === false) continue;
    // only gyms whose software plan includes Xero (the platform owner's gym always does)
    const { data: acc } = await admin.from("gym_accounts").select("status, flags, platform_plans(features)").eq("gym_id", c.gym_id).maybeSingle();
    const feats = (acc?.platform_plans as unknown as { features: string[] } | null)?.features ?? [];
    const flag = (acc?.flags as Record<string, boolean> | null)?.xero;
    if (acc && acc.status !== "comped" && flag !== true && (flag === false || !feats.includes("xero"))) continue;
    try {
      const r = await syncGym(c.gym_id);
      gyms++; sent += r.sent + r.updated; failed += r.failed;
    } catch { failed++; }
  }
  return { gyms, sent, failed };
}

/** Status for the settings page: no tokens leave the server. */
export async function xeroStatus(gymId: string) {
  const { data } = await supabaseAdmin().from("xero_connections")
    .select("tenant_name, status, last_error, last_sync_at, accounts, accounts_at, connected_at").eq("gym_id", gymId).maybeSingle();
  return data as Pick<XeroConn, "tenant_name" | "status" | "last_error" | "last_sync_at" | "accounts" | "accounts_at"> & { connected_at: string } | null;
}
