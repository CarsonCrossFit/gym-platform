// A pretend Xero for local tests: OAuth sign-in, connections, chart of accounts and manual journals.
// Run: node tests/fake-xero.mjs   (port 4455). Inspect: GET /_state. Reset: POST /_reset.
import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.FAKE_XERO_PORT || 4455);
const CLIENT = { id: "test-client", secret: "test-secret-for-local-dev" };
const TENANT = { id: "tenant-test-org", name: "Test Fitness LLC" };
const ACCOUNTS = [
  { Code: "1000", Name: "Bluevine Checking", Type: "BANK", Class: "ASSET", Status: "ACTIVE" },
  { Code: "1310", Name: "Other Receivables", Type: "CURRENT", Class: "ASSET", Status: "ACTIVE" },
  { Code: "2230", Name: "Sales Tax", Type: "CURRLIAB", Class: "LIABILITY", Status: "ACTIVE" },
  { Code: "4000", Name: "Sale of Goods", Type: "REVENUE", Class: "REVENUE", Status: "ACTIVE" },
  { Code: "4100", Name: "Service Revenue", Type: "REVENUE", Class: "REVENUE", Status: "ACTIVE" },
  { Code: "4300", Name: "Returns and Allowances", Type: "REVENUE", Class: "REVENUE", Status: "ACTIVE" },
  { Code: "6040", Name: "Merchant Fees", Type: "EXPENSE", Class: "EXPENSE", Status: "ACTIVE" },
  { Code: "9999", Name: "Old account", Type: "EXPENSE", Class: "EXPENSE", Status: "ARCHIVED" },
];

let state;
function reset() {
  state = { codes: {}, access: {}, refresh: {}, journals: {}, idem: {}, calls: [], connections: [], expireNext: false };
}
reset();

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function issue(eventId) {
  const access = `${b64u({ alg: "none" })}.${b64u({ authentication_event_id: eventId, n: crypto.randomUUID() })}.sig`;
  const refresh = `rt-${crypto.randomUUID()}`;
  state.access[access] = { exp: Date.now() + 1800_000, eventId };
  state.refresh[refresh] = { eventId };
  return { access_token: access, refresh_token: refresh, expires_in: state.expireNext ? 1 : 1800, token_type: "Bearer", scope: "openid profile email offline_access accounting.manualjournals accounting.settings.read" };
}
const send = (res, code, body, headers = {}) => { res.writeHead(code, { "content-type": "application/json", ...headers }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const readBody = (req) => new Promise((ok) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => ok(d)); });

function checkBasic(req) {
  const h = req.headers.authorization || "";
  const [id, secret] = Buffer.from(h.replace(/^Basic /, ""), "base64").toString().split(":");
  return id === CLIENT.id && secret === CLIENT.secret;
}
function bearer(req) {
  const t = (req.headers.authorization || "").replace(/^Bearer /, "");
  const a = state.access[t];
  return a && a.exp > Date.now() ? a : null;
}

function validate(j) {
  const errs = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(j.Date || "")) errs.push("Date is required");
  if (!j.Narration) errs.push("Narration is required");
  let sum = 0;
  for (const l of j.JournalLines || []) {
    const a = ACCOUNTS.find((x) => x.Code === l.AccountCode && x.Status === "ACTIVE");
    if (!a) errs.push(`Account code '${l.AccountCode}' is not a valid code for this document.`);
    else if (a.Type === "BANK") errs.push("Bank accounts cannot be used in manual journals.");
    sum += Math.round(Number(l.LineAmount) * 100);
  }
  if ((j.JournalLines || []).length < 2) errs.push("A manual journal needs at least two lines.");
  if (sum !== 0) errs.push(`The journal doesn't balance (off by ${(sum / 100).toFixed(2)}).`);
  return errs;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const body = await readBody(req);
  state.calls.push(`${req.method} ${url.pathname}`);

  // ---- test helpers
  if (url.pathname === "/_state") return send(res, 200, { journals: Object.values(state.journals), calls: state.calls, connections: state.connections, refreshTokens: Object.keys(state.refresh).length });
  if (url.pathname === "/_reset") { reset(); return send(res, 200, { ok: true }); }
  if (url.pathname === "/_expire") { for (const k of Object.keys(state.access)) state.access[k].exp = 0; return send(res, 200, { ok: true }); }

  // ---- OAuth
  if (url.pathname === "/identity/connect/authorize") {
    const p = url.searchParams;
    if (p.get("client_id") !== CLIENT.id) return send(res, 400, { error: "invalid_client" });
    if (!p.get("scope")?.includes("accounting.manualjournals")) return send(res, 400, { error: "invalid_scope" });
    const code = `code-${crypto.randomUUID()}`;
    const eventId = crypto.randomUUID();
    state.codes[code] = { redirect: p.get("redirect_uri"), eventId };
    // The person picks their organisation and presses Allow.
    if (!state.connections.find((c) => c.tenantId === TENANT.id)) state.connections.push({ id: `conn-${crypto.randomUUID()}`, tenantId: TENANT.id, tenantType: "ORGANISATION", tenantName: TENANT.name, authEventId: eventId, updatedDateUtc: new Date().toISOString() });
    else state.connections.forEach((c) => (c.authEventId = eventId));
    const back = new URL(p.get("redirect_uri"));
    back.searchParams.set("code", code); back.searchParams.set("state", p.get("state"));
    res.writeHead(302, { location: back.toString() }); return res.end();
  }
  if (url.pathname === "/connect/token" && req.method === "POST") {
    if (!checkBasic(req)) return send(res, 401, { error: "invalid_client" });
    const f = new URLSearchParams(body);
    if (f.get("grant_type") === "authorization_code") {
      const c = state.codes[f.get("code")];
      if (!c || c.redirect !== f.get("redirect_uri")) return send(res, 400, { error: "invalid_grant" });
      delete state.codes[f.get("code")];
      return send(res, 200, issue(c.eventId));
    }
    if (f.get("grant_type") === "refresh_token") {
      const r = state.refresh[f.get("refresh_token")];
      if (!r) return send(res, 400, { error: "invalid_grant" });
      delete state.refresh[f.get("refresh_token")];   // refresh tokens are single use
      state.expireNext = false;
      return send(res, 200, issue(r.eventId));
    }
    return send(res, 400, { error: "unsupported_grant_type" });
  }
  if (url.pathname === "/connect/revocation" && req.method === "POST") {
    if (!checkBasic(req)) return send(res, 401, { error: "invalid_client" });
    delete state.refresh[new URLSearchParams(body).get("token")];
    state.connections = [];
    return send(res, 200, undefined);
  }

  // ---- API
  if (url.pathname.startsWith("/connections")) {
    if (!bearer(req)) return send(res, 401, { Title: "Unauthorized" });
    if (req.method === "DELETE") { state.connections = state.connections.filter((c) => !url.pathname.endsWith(c.id)); return send(res, 204, undefined); }
    return send(res, 200, state.connections);
  }
  if (url.pathname.startsWith("/api.xro/2.0/")) {
    if (!bearer(req)) return send(res, 401, { Title: "Unauthorized", Detail: "TokenExpired" });
    if (req.headers["xero-tenant-id"] !== TENANT.id) return send(res, 403, { Title: "Forbidden" });
    if (url.pathname === "/api.xro/2.0/Accounts") return send(res, 200, { Accounts: ACCOUNTS });
    if (url.pathname === "/api.xro/2.0/ManualJournals" && req.method === "POST") {
      const key = req.headers["idempotency-key"];
      if (key && state.idem[key]) return send(res, 200, state.idem[key]);
      const input = JSON.parse(body || "{}").ManualJournals || [];
      const out = input.map((j) => {
        if (j.ManualJournalID) {
          const cur = state.journals[j.ManualJournalID];
          if (!cur) return { ...j, StatusAttributeString: "ERROR", ValidationErrors: [{ Message: "Manual journal not found" }] };
          if (j.Status === "VOIDED" || j.Status === "DELETED") { cur.Status = j.Status; cur.updates++; return { ...cur, StatusAttributeString: "OK" }; }
          const next = { ...cur, ...j, JournalLines: j.JournalLines ?? cur.JournalLines };
          const errs = validate(next);
          if (errs.length) return { ...j, StatusAttributeString: "ERROR", ValidationErrors: errs.map((m) => ({ Message: m })) };
          Object.assign(cur, next, { updates: cur.updates + 1 });
          return { ...cur, StatusAttributeString: "OK" };
        }
        const errs = validate(j);
        if (errs.length) return { ...j, StatusAttributeString: "ERROR", ValidationErrors: errs.map((m) => ({ Message: m })) };
        const id = crypto.randomUUID();
        state.journals[id] = { ...j, ManualJournalID: id, Status: j.Status || "DRAFT", updates: 0 };
        return { ...state.journals[id], StatusAttributeString: "OK" };
      });
      const resp = { ManualJournals: out };
      if (key) state.idem[key] = resp;
      return send(res, 200, resp);
    }
    return send(res, 404, { Title: "Not found" });
  }
  send(res, 404, { error: "not found" });
});
server.listen(PORT, () => console.log(`fake Xero on http://localhost:${PORT}`));
