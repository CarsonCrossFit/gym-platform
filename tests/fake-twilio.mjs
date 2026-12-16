// A tiny stand-in for Twilio, for local tests of "each gym texts from its own Twilio account".
// Point the app at it with TWILIO_API_BASE=http://localhost:4488 (non-production only).
//   node tests/fake-twilio.mjs            (port 4488)
// Test helpers: POST /_account {sid, token, numbers: ["+1..."], services: {MG...: ["+1..."]}}, GET /_state, POST /_reset
import http from "node:http";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.FAKE_TWILIO_PORT ?? 4488);
let db;
const reset = () => { db = { accounts: {}, messages: [], hooks: {}, calls: [] }; };
reset();
const json = (res, obj, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let body = "";
  for await (const c of req) body += c;
  const p = url.pathname;
  const form = req.headers["content-type"]?.includes("json") ? (body ? JSON.parse(body) : {}) : Object.fromEntries(new URLSearchParams(body));
  if (p === "/_reset") { reset(); return json(res, { ok: true }); }
  if (p === "/_state") return json(res, db);
  if (p === "/_account" && req.method === "POST") {
    db.accounts[form.sid] = { sid: form.sid, token: form.token, numbers: (form.numbers ?? []).map((n) => ({ sid: `PN${randomBytes(16).toString("hex")}`, phone_number: n })), services: form.services ?? {} };
    return json(res, { ok: true });
  }
  // Basic auth: AccountSid:AuthToken
  const [user, pass] = Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString().split(":");
  const acct = db.accounts[user];
  if (!acct || acct.token !== pass) return json(res, { code: 20003, message: "Authenticate", status: 401 }, 401);
  let m;
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\.json$/))) return m[1] === acct.sid ? json(res, { sid: acct.sid, status: "active" }) : json(res, { message: "Not found" }, 404);
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\/IncomingPhoneNumbers\.json$/))) {
    const want = url.searchParams.get("PhoneNumber");
    return json(res, { incoming_phone_numbers: acct.numbers.filter((n) => !want || n.phone_number === want) });
  }
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\/IncomingPhoneNumbers\/(PN\w+)\.json$/)) && req.method === "POST") {
    const n = acct.numbers.find((x) => x.sid === m[2]);
    if (!n) return json(res, { message: "Not found" }, 404);
    // Voice and SMS settings are updated separately, so keep whatever this request leaves out.
    if ("SmsUrl" in form) n.sms_url = form.SmsUrl;
    if ("VoiceUrl" in form) n.voice_url = form.VoiceUrl;
    if ("StatusCallback" in form) n.status_callback = form.StatusCallback;
    db.hooks[n.phone_number] = { ...(db.hooks[n.phone_number] ?? {}), ...("SmsUrl" in form ? { sms_url: form.SmsUrl, status: form.StatusCallback } : {}), ...("VoiceUrl" in form ? { voice_url: form.VoiceUrl, voice_status: form.StatusCallback } : {}) };
    return json(res, n);
  }
  if ((m = p.match(/^\/v1\/Services\/(MG\w+)$/)) && req.method === "POST") {
    if (!acct.services[m[1]]) return json(res, { message: "Not found" }, 404);
    db.hooks[m[1]] = { sms_url: form.InboundRequestUrl, status: form.StatusCallback };
    return json(res, { sid: m[1], inbound_request_url: form.InboundRequestUrl });
  }
  if ((m = p.match(/^\/v1\/Services\/(MG\w+)\/PhoneNumbers$/))) return json(res, { phone_numbers: (acct.services[m[1]] ?? []).map((n) => ({ phone_number: n })) });
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\/Messages\.json$/)) && req.method === "POST") {
    const msg = { sid: `SM${randomBytes(16).toString("hex")}`, account_sid: acct.sid, to: form.To, from: form.From ?? null, messaging_service_sid: form.MessagingServiceSid ?? null, body: form.Body, status: "queued" };
    db.messages.push(msg);
    return json(res, msg, 201);
  }
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\/Calls\.json$/)) && req.method === "POST") {
    if (!form.To || !form.From || !(form.Url || form.Twiml)) return json(res, { code: 21205, message: "To, From and Url are required" }, 400);
    const call = { sid: `CA${randomBytes(16).toString("hex")}`, account_sid: acct.sid, to: form.To, from: form.From, url: form.Url ?? null, status_callback: form.StatusCallback ?? null, events: form.StatusCallbackEvent ?? null, timeout: form.Timeout ?? null, status: "queued" };
    db.calls.push(call);
    return json(res, call, 201);
  }
  if ((m = p.match(/^\/2010-04-01\/Accounts\/(AC\w+)\/Recordings\/(RE\w+)\.mp3$/))) {
    // A few bytes that start like an MP3 file (ID3 tag), enough for the app to pass along.
    res.writeHead(200, { "content-type": "audio/mpeg" });
    return res.end(Buffer.concat([Buffer.from("ID3"), Buffer.alloc(64, 1)]));
  }
  return json(res, { message: `fake-twilio doesn't know ${req.method} ${p}` }, 404);
}).listen(PORT, () => console.log(`fake Twilio on :${PORT}`));
