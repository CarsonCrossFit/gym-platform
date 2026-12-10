// Stand-in for the Resend email API in local tests. Keeps every email in memory.
//   node tests/fake-resend.mjs   (port 4477)   then RESEND_API_URL=http://localhost:4477
// Helpers: GET /_emails, POST /_reset, POST /_domain {"status":"verified"|"pending"}
import http from "node:http";
import { randomBytes } from "node:crypto";
const PORT = Number(process.env.FAKE_RESEND_PORT ?? 4477);
let emails = [], domainStatus = "verified";
http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const url = new URL(req.url, "http://x");
  const json = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (url.pathname === "/_emails") return json(emails);
  if (url.pathname === "/_reset") { emails = []; domainStatus = "verified"; return json({ ok: true }); }
  if (url.pathname === "/_domain") { domainStatus = JSON.parse(body || "{}").status ?? "verified"; return json({ ok: true }); }
  if (!(req.headers.authorization ?? "").startsWith("Bearer re_")) return json({ message: "API key is invalid" }, 401);
  if (url.pathname === "/emails" && req.method === "POST") {
    const e = JSON.parse(body);
    if (!e.to || !e.subject || !e.from) return json({ message: "Missing to, from or subject" }, 422);
    const id = randomBytes(8).toString("hex");
    emails.push({ id, ...e, at: new Date().toISOString() });
    return json({ id });
  }
  if (url.pathname === "/domains") return json({ data: [{ id: "d1", name: "carsoncrossfit.test", status: domainStatus }] });
  json({ message: "not found" }, 404);
}).listen(PORT, () => console.log(`fake Resend on :${PORT}`));
