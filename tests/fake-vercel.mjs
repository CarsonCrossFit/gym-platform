// Pretend Vercel API for local tests of custom domains. VERCEL_API_BASE=http://localhost:4499
// POST /__ready {"domain": "..."} makes a domain's DNS "point here".
import http from "node:http";
const domains = new Map(); // name -> { verified }
const ready = new Set();
const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let body = "";
  for await (const c of req) body += c;
  const json = body ? JSON.parse(body) : {};
  if (req.headers.authorization !== "Bearer test-vercel-token" && !url.pathname.startsWith("/__")) return send(res, 403, { error: { code: "forbidden", message: "Not authorized" } });
  let m;
  if (url.pathname === "/__ready") { ready.add(json.domain); return send(res, 200, { ok: true }); }
  if (url.pathname === "/__reset") { domains.clear(); ready.clear(); return send(res, 200, { ok: true }); }
  if (url.pathname === "/__state") return send(res, 200, { domains: [...domains.keys()], ready: [...ready] });
  if ((m = url.pathname.match(/^\/v10\/projects\/([^/]+)\/domains$/)) && req.method === "POST") {
    if (/taken/.test(json.name)) return send(res, 409, { error: { code: "domain_already_in_use", message: "in use" } });
    domains.set(json.name, { verified: !/needtxt/.test(json.name) });
    return send(res, 200, { name: json.name, verified: domains.get(json.name).verified });
  }
  if ((m = url.pathname.match(/^\/v9\/projects\/([^/]+)\/domains\/([^/]+)(\/verify)?$/))) {
    const d = decodeURIComponent(m[2]);
    if (req.method === "DELETE") { domains.delete(d); return send(res, 200, {}); }
    const row = domains.get(d);
    if (!row) return send(res, 404, { error: { code: "not_found", message: "Domain not found" } });
    if (m[3] && ready.has(d)) row.verified = true;
    return send(res, 200, { name: d, verified: row.verified, ...(row.verified ? {} : { verification: [{ type: "TXT", domain: `_vercel.${d.split(".").slice(-2).join(".")}`, value: "vc-domain-verify=" + d + ",abc123", reason: "pending_domain_verification" }] }) });
  }
  if ((m = url.pathname.match(/^\/v6\/domains\/([^/]+)\/config$/))) {
    const d = decodeURIComponent(m[1]);
    return send(res, 200, { configuredBy: ready.has(d) ? "CNAME" : null, acceptedChallenges: ["http-01"], misconfigured: !ready.has(d),
      recommendedCNAME: [{ rank: 2, value: "cname.vercel-dns.com." }, { rank: 1, value: "d1e2f3a4b5.vercel-dns-017.com." }],
      recommendedIPv4: [{ rank: 1, value: ["216.198.79.1"] }, { rank: 2, value: ["76.76.21.21"] }] });
  }
  send(res, 404, { error: { code: "not_found", message: "no route " + url.pathname } });
}).listen(4499, () => console.log("fake vercel on 4499"));
