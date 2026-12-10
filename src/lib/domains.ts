import "server-only";
import { cache } from "react";
import { supabaseAdmin } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";

/**
 * Each gym's own web address.
 *  - APP_DOMAIN (e.g. "usebarpath.com"): every gym gets <slug>.<APP_DOMAIN> with no setup.
 *    Needs a wildcard domain (*.usebarpath.com) on the hosting project.
 *  - Custom domains (app.mygym.com) are added to the hosting project through the Vercel API
 *    when VERCEL_TOKEN + VERCEL_PROJECT_ID are set (VERCEL_TEAM_ID if the project is in a team).
 *    Without them the platform team adds the domain in Vercel by hand and marks it connected in the console.
 */
export function appDomain() {
  return (process.env.APP_DOMAIN ?? "").trim().toLowerCase().replace(/^\*\./, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "") || null;
}

/** "carson.usebarpath.com", or null until the platform has a domain. */
export function gymSubdomain(slug: string) {
  const d = appDomain();
  return d ? `${slug}.${d}` : null;
}

/** Subdomain labels that are never a gym. */
export const RESERVED_SUBDOMAINS = new Set(["www", "app", "api", "admin", "mail", "help", "support", "status", "docs", "blog", "start", "platform"]);

/** Clean up what someone typed ("https://App.MyGym.com/") into "app.mygym.com", or explain what's wrong. */
export function cleanDomain(input: string): { domain?: string; error?: string } {
  const d = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  if (!d) return { error: "Type the web address you want to use, like app.yourgym.com." };
  if (/\s/.test(d) || !/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) return { error: "That doesn't look like a web address. Use something like app.yourgym.com." };
  const app = appDomain();
  if (app && (d === app || d.endsWith(`.${app}`))) return { error: "That address is already yours automatically. Pick a domain you own instead." };
  if (/(^|\.)vercel\.app$|(^|\.)supabase\.co$/.test(d)) return { error: "Use a domain you own." };
  return { domain: d };
}

/** True for "mygym.com" (the bare domain), false for "app.mygym.com". Good enough for the usual .com/.net/.fitness names. */
export function isApex(domain: string) {
  return domain.split(".").length === 2;
}

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string };

/** The records to add at the domain company. Uses what the hosting service recommends when it says. */
export function recordsFor(domain: string, rec?: { cname?: string | null; ip?: string | null; verify?: DnsRecord[] }) {
  const out: DnsRecord[] = [];
  if (isApex(domain)) out.push({ type: "A", name: "@", value: rec?.ip || "76.76.21.21" });
  else out.push({ type: "CNAME", name: domain.split(".").slice(0, -2).join("."), value: (rec?.cname || "cname.vercel-dns.com").replace(/\.$/, "") });
  return [...out, ...(rec?.verify ?? [])];
}

// ---------- the hosting service (Vercel) ----------
export function hostingConnected() {
  return !!(process.env.VERCEL_TOKEN && process.env.VERCEL_PROJECT_ID);
}
async function vercel(path: string, init: RequestInit = {}) {
  const base = (process.env.VERCEL_API_BASE || "https://api.vercel.com").replace(/\/$/, "");
  const team = process.env.VERCEL_TEAM_ID;
  const url = `${base}${path}${team ? `${path.includes("?") ? "&" : "?"}teamId=${encodeURIComponent(team)}` : ""}`;
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}`, "Content-Type": "application/json", ...(init.headers ?? {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body: body as Record<string, unknown> };
}
const project = () => encodeURIComponent(process.env.VERCEL_PROJECT_ID!);

export async function addToHosting(domain: string): Promise<{ ok: boolean; error?: string }> {
  if (!hostingConnected()) return { ok: false };
  const r = await vercel(`/v10/projects/${project()}/domains`, { method: "POST", body: JSON.stringify({ name: domain }) });
  if (r.ok) return { ok: true };
  const err = (r.body.error ?? {}) as { code?: string; message?: string };
  if (err.code === "domain_already_in_use" || r.status === 409) {
    // already on this project is fine; anywhere else means someone else is using it
    const mine = await vercel(`/v9/projects/${project()}/domains/${encodeURIComponent(domain)}`);
    if (mine.ok) return { ok: true };
    return { ok: false, error: "That domain is already connected to another website. Remove it there first." };
  }
  return { ok: false, error: err.message || `The hosting service said no (${r.status}).` };
}

export async function removeFromHosting(domain: string) {
  if (!hostingConnected()) return;
  await vercel(`/v9/projects/${project()}/domains/${encodeURIComponent(domain)}`, { method: "DELETE" });
}

/** Ask the hosting service whether the domain points here and has its security certificate. */
export async function checkHosting(domain: string): Promise<{ status: "active" | "pending"; records: DnsRecord[]; error: string | null }> {
  const d = encodeURIComponent(domain);
  let pd = await vercel(`/v9/projects/${project()}/domains/${d}`);
  if (pd.ok && pd.body.verified === false) {
    await vercel(`/v9/projects/${project()}/domains/${d}/verify`, { method: "POST" });
    pd = await vercel(`/v9/projects/${project()}/domains/${d}`);
  }
  const cfg = await vercel(`/v6/domains/${d}/config?projectIdOrName=${project()}`);
  const pick = <T,>(arr: unknown) => ((arr as { rank: number; value: T }[] | undefined) ?? []).sort((a, b) => a.rank - b.rank)[0]?.value;
  const ipv = pick<string[]>(cfg.body.recommendedIPv4);
  const verify = ((pd.body.verification as { type: string; domain: string; value: string }[] | undefined) ?? [])
    .filter((v) => v.type?.toUpperCase() === "TXT")
    .map((v) => ({ type: "TXT" as const, name: v.domain.endsWith(`.${domain}`) || v.domain === domain ? v.domain.replace(new RegExp(`\\.?${domain.replace(/\./g, "\\.")}$`), "").replace(/\.$/, "") || "@" : v.domain, value: v.value }));
  const records = recordsFor(domain, { cname: pick<string>(cfg.body.recommendedCNAME) ?? null, ip: Array.isArray(ipv) ? ipv[0] : null, verify: pd.body.verified === false ? verify : [] });
  if (!pd.ok) return { status: "pending", records, error: "The hosting service doesn't have this domain yet. Press Check again in a minute." };
  const ready = pd.body.verified !== false && cfg.ok && cfg.body.misconfigured === false;
  return { status: ready ? "active" : "pending", records, error: ready ? null : "Not pointing here yet. Add the records below at your domain company. It can take from a few minutes to a few hours." };
}

/** Run a check and save the result. Used by the Check button and the nightly job. */
export async function refreshDomain(id: string) {
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("gym_domains").select("id, domain, status, hosting_added").eq("id", id).maybeSingle();
  if (!row) return null;
  if (!hostingConnected()) {
    await admin.from("gym_domains").update({ last_checked_at: new Date().toISOString() }).eq("id", id);
    return row.status as string;
  }
  if (!row.hosting_added) {
    const a = await addToHosting(row.domain);
    if (!a.ok) {
      await admin.from("gym_domains").update({ status: "failed", last_error: a.error ?? "Couldn't add it.", last_checked_at: new Date().toISOString() }).eq("id", id);
      return "failed";
    }
    await admin.from("gym_domains").update({ hosting_added: true }).eq("id", id);
  }
  const c = await checkHosting(row.domain);
  await admin.from("gym_domains").update({
    status: c.status, records: c.records, last_error: c.error, last_checked_at: new Date().toISOString(),
    ...(c.status === "active" && row.status !== "active" ? { verified_at: new Date().toISOString() } : {}),
  }).eq("id", id);
  return c.status;
}

/** The address members and leads should see for this gym: its own domain, then its subdomain, then the app's main address. */
export const gymBaseUrl = cache(async (gymId: string, slug: string) => {
  const { data } = await supabaseAdmin().from("gym_domains").select("domain").eq("gym_id", gymId).eq("status", "active").order("verified_at").limit(1).maybeSingle();
  if (data?.domain) return `https://${data.domain}`;
  const sub = gymSubdomain(slug);
  return sub ? `https://${sub}` : siteUrl();
});
