// A tiny stand-in for the Stripe API, for local tests of the Phase 8 money flows (moving cards from
// Kilo, the $1 test charge) and Phase 9 Stripe Connect (each gym's own account: the Stripe-Account header
// keeps every object inside the account that made it, like real Stripe). It keeps state in memory and
// only knows the calls the app makes. Connect: POST /v2/core/accounts, /v2/core/account_links,
// GET /v2/core/accounts/:id, /v1/accounts/:id, /oauth/authorize (redirects back with a code), /oauth/token.
//   node tests/fake-stripe.mjs            (port 4466)
// Point the app at it with STRIPE_SECRET_KEY=sk_test_... and STRIPE_API_BASE=http://localhost:4466.
// Test helpers: GET /_state, POST /_reset, POST /_customer {email,name,phone,card:true}, GET /_checkout/:id (pays/saves and redirects),
// POST /_sub/:id {status} (Stripe moved a subscription on), GET /_portal (Stripe's billing page: straight back).
import http from "node:http";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.FAKE_STRIPE_PORT ?? 4466);
let db;
const reset = () => { db = { customers: {}, pms: {}, products: {}, prices: {}, subs: {}, sessions: {}, setupIntents: {}, pis: {}, refunds: {}, idem: {}, calls: [], webhooks: [], accounts: {}, codes: {} }; };
reset();
const id = (p) => `${p}_${randomBytes(8).toString("hex")}`;
const now = () => Math.floor(Date.now() / 1000);

// Stripe sends form bodies with bracket keys: items[0][price]=x&metadata[a]=b
function parseForm(body) {
  const out = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const parts = k.replace(/\]/g, "").split("[");
    let cur = out;
    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      const nextIsIndex = !last && /^\d+$/.test(parts[i + 1]);
      if (last) cur[p] = v;
      else { cur[p] ??= nextIsIndex ? [] : {}; cur = cur[p]; }
    });
  }
  return out;
}
const list = (arr, url) => {
  const limit = Number(url.searchParams.get("limit") ?? 10);
  const after = url.searchParams.get("starting_after");
  let start = 0;
  if (after) start = arr.findIndex((x) => x.id === after) + 1;
  const data = arr.slice(start, start + limit);
  return { object: "list", data, has_more: start + limit < arr.length, url: url.pathname };
};
const err = (res, status, message, code) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { type: status === 402 ? "card_error" : "invalid_request_error", message, code } })); };
const send = (res, obj, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

function addCard(customer) {
  const pm = { id: id("pm"), object: "payment_method", type: "card", customer, card: { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 } };
  db.pms[pm.id] = pm;
  return pm;
}
function subOut(sub, expand) {
  if (!expand.includes("default_payment_method") || typeof sub.default_payment_method !== "string") return sub;
  return { ...sub, default_payment_method: db.pms._raw?.[sub.default_payment_method] ?? db.pms[sub.default_payment_method] ?? sub.default_payment_method };
}
function custObj(c) { return { ...c, object: "customer", deleted: undefined }; }
function intervalSeconds(interval) { return interval === "week" ? 7 * 86400 : interval === "year" ? 366 * 86400 : 31 * 86400; }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let body = "";
  for await (const c of req) body += c;
  const p = url.pathname;
  const form = req.headers["content-type"]?.includes("json") ? (body ? JSON.parse(body) : {}) : parseForm(body);
  const idem = req.headers["idempotency-key"];
  let acct = req.headers["stripe-account"] ?? null;
  // Stripe's hosted checkout page belongs to the account that made the session
  const co = p.match(/^\/_checkout\/(cs_\w+)$/);
  if (co) acct = (db.sessions._raw ?? db.sessions)[co[1]]?._acct ?? null;
  if (!p.startsWith("/_")) db.calls.push({ method: req.method, path: p, form, account: acct });
  // objects live in the account that created them; another account (or the platform) can't see them
  for (const k of ["customers", "pms", "products", "prices", "subs", "sessions", "setupIntents", "pis", "refunds"]) {
    db[k] = new Proxy(db[k]._raw ?? db[k], {
      get(t, key) { if (key === "_raw") return t; const o = t[key]; return o && typeof o === "object" && (o._acct ?? null) !== acct ? undefined : o; },
      set(t, key, v) { if (v && typeof v === "object" && !("_acct" in v)) Object.defineProperty(v, "_acct", { value: acct, enumerable: false, writable: true }); t[key] = v; return true; },
      ownKeys(t) { return Reflect.ownKeys(t).filter((key) => (t[key]?._acct ?? null) === acct); },
      getOwnPropertyDescriptor(t, key) { return (t[key]?._acct ?? null) === acct ? Reflect.getOwnPropertyDescriptor(t, key) : undefined; },
    });
  }
  if (idem && req.method === "POST" && db.idem[`${p}|${idem}`]) return send(res, db.idem[`${p}|${idem}`]);
  const done = (obj, status = 200) => { if (idem && req.method === "POST") db.idem[`${p}|${idem}`] = obj; send(res, obj, status); };
  let m;

  // ---- test helpers
  if (p === "/_state") { const out = {}; for (const [k, v] of Object.entries(db)) out[k] = v?._raw ?? v; return send(res, out); }
  if ((m = p.match(/^\/_onboard\/(acct_\w+)$/))) {
    const a = db.accounts[m[1]];
    if (!a) return err(res, 404, "no account");
    a.configuration.merchant.capabilities.card_payments.status = "active";
    res.writeHead(302, { location: url.searchParams.get("return") }); return res.end();
  }
  if (p === "/oauth/authorize") {
    // the gym "logs in" to an existing Stripe account and approves the platform
    const a = { id: id("acct"), object: "account", display_name: "Existing Gym Stripe", charges_enabled: true, oauth: true };
    db.accounts[a.id] = a;
    const code = id("ac"); db.codes[code] = a.id;
    const back = new URL(url.searchParams.get("redirect_uri"));
    back.searchParams.set("code", code); back.searchParams.set("state", url.searchParams.get("state") ?? "");
    res.writeHead(302, { location: back.toString() }); return res.end();
  }
  if (p === "/_reset") { reset(); return send(res, { ok: true }); }
  if (p === "/_portal") { res.writeHead(302, { location: url.searchParams.get("return") || "/" }); return res.end(); }
  if ((m = p.match(/^\/_sub\/(sub_\w+)$/)) && req.method === "POST") {
    // test helper: Stripe moved the subscription on (trial over, a payment failed or recovered, cancelled)
    const sub = (db.subs._raw ?? db.subs)[m[1]];
    if (!sub) return err(res, 404, "no subscription");
    if (form.status) sub.status = form.status;
    if (form.status === "active" && sub.trial_end) { const it = sub.items.data[0]; it.current_period_start = now(); it.current_period_end = now() + intervalSeconds(it.price.recurring?.interval); }
    return send(res, sub);
  }
  if (p === "/_customer" && req.method === "POST") {
    const c = { id: id("cus"), email: form.email ?? null, name: form.name ?? null, phone: form.phone ?? null, metadata: {}, invoice_settings: { default_payment_method: null }, created: now() };
    db.customers[c.id] = c;
    if (form.card !== "false" && form.card !== false) { const pm = addCard(c.id); if (form.default !== "false") c.invoice_settings.default_payment_method = pm.id; }
    return send(res, c);
  }
  if ((m = p.match(/^\/_checkout\/(cs_\w+)$/))) {
    const s = db.sessions[m[1]];
    if (!s) return err(res, 404, "no session");
    if (url.searchParams.get("cancel")) { res.writeHead(302, { location: s.cancel_url }); return res.end(); }
    if (s.mode === "setup") {
      const pm = addCard(s.customer);
      const si = { id: id("seti"), object: "setup_intent", status: "succeeded", payment_method: pm.id, customer: s.customer, metadata: s.metadata };
      db.setupIntents[si.id] = si; s.setup_intent = si.id;
    } else if (s.mode === "subscription") {
      const price = db.prices[s._items?.[0]?.price];
      if (!price) return err(res, 400, "no price on the session");
      const pm = addCard(s.customer);
      const trialEnd = s._subData?.trial_end ? Number(s._subData.trial_end) : null;
      const sub = { id: id("sub"), object: "subscription", customer: s.customer, status: trialEnd ? "trialing" : "active", default_payment_method: pm.id, billing_cycle_anchor: now(),
        trial_end: trialEnd, metadata: s._subData?.metadata ?? {}, application_fee_percent: s._subData?.application_fee_percent ? Number(s._subData.application_fee_percent) : null,
        cancel_at_period_end: false, cancel_at: null,
        items: { object: "list", data: [{ id: id("si"), price, current_period_start: now(), current_period_end: trialEnd ?? now() + intervalSeconds(price.recurring?.interval) }] },
        cancel_at_period_end: false, pause_collection: null };
      db.subs[sub.id] = sub; s.subscription = sub.id; s.payment_status = "paid";
    } else if (s.mode === "payment") {
      const pi = { id: id("pi"), object: "payment_intent", status: "succeeded", amount: s.amount_total, livemode: false, metadata: s.payment_intent_data?.metadata ?? {} };
      db.pis[pi.id] = pi; s.payment_intent = pi.id; s.payment_status = "paid";
    }
    s.status = "complete";
    res.writeHead(302, { location: s.success_url.replace("{CHECKOUT_SESSION_ID}", s.id) });
    return res.end();
  }

  // ---- Connect
  if (p === "/oauth/token" && req.method === "POST") {
    const a = db.codes[form.code]; delete db.codes[form.code];
    return a ? send(res, { stripe_user_id: a, scope: "read_write", livemode: false }) : send(res, { error: "invalid_grant", error_description: "Authorization code does not exist" }, 400);
  }
  if (p === "/oauth/deauthorize" && req.method === "POST") { const a = db.accounts[form.stripe_user_id]; if (a) a.deauthorized = true; return send(res, { stripe_user_id: form.stripe_user_id }); }
  if (p === "/v2/core/accounts" && req.method === "POST") {
    const a = { id: id("acct"), object: "v2.core.account", display_name: form.display_name, contact_email: form.contact_email, dashboard: form.dashboard,
      defaults: form.defaults, metadata: form.metadata ?? {}, requirements: { entries: [{ description: "Business details and bank account", minimum_deadline: { status: "currently_due" } }] },
      configuration: { merchant: { capabilities: { card_payments: { status: form.configuration?.merchant?.capabilities?.card_payments?.requested ? "pending" : "inactive" } } } } };
    db.accounts[a.id] = a; return done(a);
  }
  if ((m = p.match(/^\/v2\/core\/accounts\/(acct_\w+)$/))) {
    const a = db.accounts[m[1]];
    if (!a) return err(res, 404, "No such account", "resource_missing");
    if (a.deauthorized) return err(res, 403, `The provided key does not have access to account '${a.id}'. Application access may have been revoked.`, "account_invalid");
    if (a.oauth) return err(res, 400, "Use the v1 API for this account");
    const active = a.configuration.merchant.capabilities.card_payments.status === "active";
    return send(res, { ...a, requirements: { entries: active ? [] : a.requirements.entries } });
  }
  if ((m = p.match(/^\/v1\/accounts\/(acct_\w+)$/))) {
    const a = db.accounts[m[1]];
    if (!a) return err(res, 404, "No such account", "resource_missing");
    if (a.deauthorized) return err(res, 403, `The provided key does not have access to account '${a.id}'. Application access may have been revoked.`, "account_invalid");
    return send(res, { id: a.id, object: "account", charges_enabled: a.oauth ? !a.deauthorized : a.configuration.merchant.capabilities.card_payments.status === "active",
      settings: { dashboard: { display_name: a.display_name } }, requirements: { currently_due: [] } });
  }
  if (p === "/v2/core/account_links" && req.method === "POST") {
    const a = db.accounts[form.account];
    if (!a) return err(res, 404, "No such account", "resource_missing");
    const ob = form.use_case?.account_onboarding ?? {};
    return send(res, { object: "v2.core.account_link", account: a.id, url: `http://localhost:${PORT}/_onboard/${a.id}?return=${encodeURIComponent(ob.return_url ?? "")}`, use_case: form.use_case });
  }

  // ---- API
  if (p === "/v1/balance") return send(res, { object: "balance", available: [{ amount: 0, currency: "usd" }], pending: [], livemode: false });
  if (p === "/v1/webhook_endpoints") return send(res, list(db.webhooks, url));

  if (p === "/v1/customers" && req.method === "POST") {
    const c = { id: id("cus"), email: form.email ?? null, name: form.name ?? null, phone: form.phone ?? null, metadata: form.metadata ?? {}, invoice_settings: { default_payment_method: null }, created: now() };
    db.customers[c.id] = c; return done(custObj(c));
  }
  if (p === "/v1/customers" && req.method === "GET") return send(res, list(Object.values(db.customers).map(custObj), url));
  if ((m = p.match(/^\/v1\/customers\/(cus_\w+)\/payment_methods$/))) return send(res, list(Object.values(db.pms).filter((x) => x.customer === m[1]), url));
  // account credit (referral rewards, staff credit): a balance transaction on the customer
  if ((m = p.match(/^\/v1\/customers\/(cus_\w+)\/balance_transactions$/)) && req.method === "POST") {
    const c = db.customers[m[1]];
    if (!c) return err(res, 404, "No such customer", "resource_missing");
    c.balance = (c.balance ?? 0) + Number(form.amount);
    return done({ id: id("cbtxn"), object: "customer_balance_transaction", customer: c.id, amount: Number(form.amount), currency: form.currency ?? "usd", description: form.description ?? null, ending_balance: c.balance });
  }
  if ((m = p.match(/^\/v1\/customers\/(cus_\w+)$/))) {
    const c = db.customers[m[1]];
    if (!c) return err(res, 404, `No such customer: '${m[1]}'`, "resource_missing");
    if (req.method === "POST") {
      if (form.invoice_settings?.default_payment_method) {
        const pm = db.pms[form.invoice_settings.default_payment_method];
        if (!pm || pm.customer !== c.id) return err(res, 400, "The payment method doesn't belong to this customer.");
        c.invoice_settings.default_payment_method = pm.id;
      }
      for (const k of ["email", "name", "phone"]) if (form[k] !== undefined) c[k] = form[k];
    }
    return done(custObj(c));
  }

  if (p === "/v1/products" && req.method === "POST") { const pr = { id: id("prod"), object: "product", ...form, active: form.active !== "false" }; db.products[pr.id] = pr; return done(pr); }
  if ((m = p.match(/^\/v1\/products\/(prod_\w+)$/))) { const pr = db.products[m[1]]; if (!pr) return err(res, 404, "No such product", "resource_missing"); Object.assign(pr, form); return done(pr); }
  if (p === "/v1/prices" && req.method === "POST") {
    if (!db.products[form.product]) return err(res, 400, `No such product: '${form.product}'`);
    const pr = { id: id("price"), object: "price", product: form.product, currency: form.currency, unit_amount: Number(form.unit_amount), active: true, recurring: form.recurring ? { interval: form.recurring.interval } : null, metadata: form.metadata ?? {} };
    db.prices[pr.id] = pr; return done(pr);
  }
  if ((m = p.match(/^\/v1\/prices\/(price_\w+)$/))) { const pr = db.prices[m[1]]; if (!pr) return err(res, 404, "No such price", "resource_missing"); if (req.method === "POST") { if (form.active !== undefined) pr.active = form.active === "true"; } return done(pr); }

  if (p === "/v1/subscriptions" && req.method === "POST") {
    const c = db.customers[form.customer];
    if (!c) return err(res, 400, `No such customer: '${form.customer}'`);
    const pmId = form.default_payment_method ?? c.invoice_settings.default_payment_method;
    if (!pmId || db.pms[pmId]?.customer !== c.id) return err(res, 400, "This customer has no attached payment source or default payment method.");
    const it = form.items?.[0] ?? {};
    let price;
    if (it.price) { price = db.prices[it.price]; if (!price) return err(res, 400, `No such price: '${it.price}'`); }
    else if (it.price_data) {
      if (!db.products[it.price_data.product]) return err(res, 400, `No such product: '${it.price_data.product}'`);
      price = { id: id("price"), object: "price", product: it.price_data.product, unit_amount: Number(it.price_data.unit_amount), recurring: { interval: it.price_data.recurring?.interval }, active: false };
      db.prices[price.id] = price;
    } else return err(res, 400, "Missing items.");
    const anchor = form.billing_cycle_anchor ? Number(form.billing_cycle_anchor) : null;
    const trialEnd = form.trial_end ? Number(form.trial_end) : null;
    if (anchor && trialEnd) return err(res, 400, "You may only specify one of these parameters: billing_cycle_anchor, trial_end.");
    if (anchor !== null) {
      if (anchor <= now()) return err(res, 400, "billing_cycle_anchor cannot be in the past.");
      if (anchor > now() + intervalSeconds(price.recurring?.interval)) return err(res, 400, "billing_cycle_anchor cannot be later than next natural billing date for plan.");
    }
    if (trialEnd !== null && trialEnd <= now() + 47 * 3600) return err(res, 400, "trial_end must be at least 48 hours in the future.");
    const end = anchor ?? trialEnd ?? now() + intervalSeconds(price.recurring?.interval);
    const sub = {
      id: id("sub"), object: "subscription", customer: c.id, status: trialEnd ? "trialing" : "active", default_payment_method: pmId,
      billing_cycle_anchor: anchor ?? now(), proration_behavior: form.proration_behavior ?? "create_prorations", trial_end: trialEnd,
      metadata: form.metadata ?? {}, items: { object: "list", data: [{ id: id("si"), price, current_period_start: now(), current_period_end: end }] },
      cancel_at_period_end: false, pause_collection: null,
    };
    db.subs[sub.id] = sub; return done(sub);
  }
  if ((m = p.match(/^\/v1\/subscriptions\/(sub_\w+)$/))) {
    const s = db.subs[m[1]];
    if (!s) return err(res, 404, "No such subscription", "resource_missing");
    if (req.method === "DELETE") { s.status = "canceled"; s.canceled_at = now(); return done(subOut(s, [])); }
    if (req.method === "POST") {
      if (form.cancel_at_period_end !== undefined) s.cancel_at_period_end = form.cancel_at_period_end === "true" || form.cancel_at_period_end === true;
      if (form.metadata) s.metadata = { ...s.metadata, ...form.metadata };
      if (form.default_payment_method) s.default_payment_method = form.default_payment_method;
      if (form.pause_collection !== undefined) s.pause_collection = form.pause_collection || null;
      // billing adjustments: a no-charge gap until trial_end; a last day (cancel_at); a member's own price (price_data)
      if (form.trial_end) { const it0 = s.items.data[0]; s.status = "trialing"; s.trial_end = Number(form.trial_end); it0.current_period_end = Number(form.trial_end); }
      if (form.cancel_at !== undefined) s.cancel_at = form.cancel_at ? Number(form.cancel_at) : null;
      if (form.items?.[0]?.price_data) {
        const pd = form.items[0].price_data;
        if (!db.products[pd.product]) return err(res, 400, `No such product: '${pd.product}'`);
        const price = { id: id("price"), object: "price", product: pd.product, currency: pd.currency ?? "usd", unit_amount: Number(pd.unit_amount), recurring: { interval: pd.recurring?.interval, interval_count: Number(pd.recurring?.interval_count ?? 1) }, active: false };
        db.prices[price.id] = price;
        const item = s.items.data.find((x) => x.id === form.items[0].id) ?? s.items.data[0];
        item.price = price; s.proration_behavior = form.proration_behavior ?? "create_prorations";
      }
      const it = form.items?.[0];
      if (it?.price) {
        const price = db.prices[it.price];
        if (!price) return err(res, 400, `No such price: '${it.price}'`);
        const item = s.items.data.find((x) => x.id === it.id) ?? s.items.data[0];
        item.price = price;
        if (price.recurring?.interval !== undefined && s.status === "active") item.current_period_end = item.current_period_start + intervalSeconds(price.recurring.interval);
        s.proration_behavior = form.proration_behavior ?? "create_prorations";
      }
    }
    const ex = [].concat(form.expand ?? [], [...url.searchParams.entries()].filter(([k]) => k.startsWith("expand")).map(([, v]) => v));
    return done(subOut(s, ex));
  }
  // plan-change preview: the difference between the new and current price (good enough for the screens)
  if (p === "/v1/invoices/create_preview" && req.method === "POST") {
    const s = db.subs[form.subscription];
    if (!s) return err(res, 400, `No such subscription: '${form.subscription}'`);
    const np = db.prices[form.subscription_details?.items?.[0]?.price];
    if (!np) return err(res, 400, "No such price");
    return send(res, { object: "invoice", amount_due: np.unit_amount - (s.items.data[0].price.unit_amount ?? 0), lines: { data: [] } });
  }
  if (p === "/v1/billing_portal/sessions" && req.method === "POST") {
    if (!db.customers[form.customer]) return err(res, 400, `No such customer: '${form.customer}'`);
    return send(res, { id: id("bps"), object: "billing_portal.session", customer: form.customer, return_url: form.return_url, url: `http://localhost:${PORT}/_portal?return=${encodeURIComponent(form.return_url ?? "")}` });
  }

  if (p === "/v1/checkout/sessions" && req.method === "POST") {
    const items = form.line_items ?? [];
    const amount = items.reduce((t, li) => t + Number(li.price_data?.unit_amount ?? (li.price ? db.prices[li.price]?.unit_amount : 0) ?? 0) * Number(li.quantity ?? 1), 0);
    if (form.mode === "setup" && !form.customer) return err(res, 400, "customer is required in setup mode here.");
    const s = {
      id: id("cs_test"), object: "checkout.session", mode: form.mode, status: "open", customer: form.customer ?? null, customer_email: form.customer_email ?? null,
      metadata: form.metadata ?? {}, success_url: form.success_url, cancel_url: form.cancel_url, amount_total: amount, payment_status: form.mode === "setup" ? "no_payment_required" : "unpaid",
      payment_intent_data: form.payment_intent_data, setup_intent: null, payment_intent: null, subscription: null, livemode: false,
    };
    Object.defineProperty(s, "_items", { value: items, enumerable: false });
    Object.defineProperty(s, "_subData", { value: form.subscription_data, enumerable: false });
    s.url = `http://localhost:${PORT}/_checkout/${s.id}`;
    db.sessions[s.id] = s; return done(s);
  }
  if ((m = p.match(/^\/v1\/checkout\/sessions\/(cs_test_\w+)$/))) { const s = db.sessions[m[1]]; return s ? send(res, s) : err(res, 404, "No such session", "resource_missing"); }
  if ((m = p.match(/^\/v1\/setup_intents\/(seti_\w+)$/))) { const si = db.setupIntents[m[1]]; return si ? send(res, si) : err(res, 404, "No such setup intent", "resource_missing"); }
  if (p === "/v1/refunds" && req.method === "POST") {
    const pi = db.pis[form.payment_intent];
    if (!pi) return err(res, 400, `No such payment_intent: '${form.payment_intent}'`);
    if (pi.refunded) return err(res, 400, "Charge has already been refunded.", "charge_already_refunded");
    pi.refunded = true;
    const r = { id: id("re"), object: "refund", payment_intent: pi.id, amount: pi.amount, status: "succeeded", metadata: form.metadata ?? {} };
    db.refunds[r.id] = r; return done(r);
  }
  return err(res, 404, `fake-stripe doesn't know ${req.method} ${p}`);
});
server.listen(PORT, () => console.log(`fake Stripe on :${PORT}`));
