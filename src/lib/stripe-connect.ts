import "server-only";
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { platformStripe, BillingError, gymStripe } from "@/lib/stripe";

// Each gym takes card payments into its own Stripe account (Stripe Connect, direct charges).
// Two ways in: create a new Stripe account through Stripe's own sign-up pages, or connect one the gym
// already has (for example the account their old software used, so saved cards come along).

const CONNECT_BASE = () => (process.env.STRIPE_CONNECT_BASE || "https://connect.stripe.com").replace(/\/$/, "");

function platform() {
  const s = platformStripe();
  if (!s) throw new BillingError("Card payments aren't switched on for the platform yet.");
  return s;
}

/** Can the "connect my existing Stripe account" button work? It needs the platform's Connect client id. */
export function oauthReady() {
  return !!process.env.STRIPE_CONNECT_CLIENT_ID && !!process.env.STRIPE_SECRET_KEY;
}

async function save(gymId: string, patch: Record<string, unknown>) {
  const { error } = await supabaseAdmin().from("gym_accounts").update({ ...patch, stripe_connect_checked_at: new Date().toISOString() }).eq("gym_id", gymId);
  if (error) throw new BillingError(error.code === "23505" ? "That Stripe account is already connected to another gym." : error.message);
}

/** A new account was linked: Stripe ids saved for the old account (customers, products) don't exist in it. */
async function forgetOldStripeIds(gymId: string) {
  const admin = supabaseAdmin();
  await admin.from("plans").update({ stripe_product_id: null, stripe_price_id: null }).eq("gym_id", gymId);
  await admin.from("people").update({ stripe_customer_id: null }).eq("gym_id", gymId).not("stripe_customer_id", "is", null);
}

/** Start (or continue) Stripe's sign-up for a new account owned by the gym. Returns the Stripe page to send the owner to. */
export async function onboardingLink(gymId: string, o: { gymName: string; email: string | null }) {
  const stripe = platform();
  const g = await gymStripe(gymId);
  if (g.direct) throw new BillingError("This gym already takes payments with the platform's own Stripe account.");
  let account = g.via === "onboarding" ? g.account : null;
  if (g.account && g.via === "oauth") throw new BillingError("This gym already has a Stripe account connected.");
  if (!account) {
    const created = await stripe.v2.core.accounts.create({
      display_name: o.gymName.slice(0, 100),
      ...(o.email ? { contact_email: o.email } : {}),
      identity: { country: "us" },
      dashboard: "full",
      defaults: { currency: "usd", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      metadata: { gym_id: gymId },
      include: ["configuration.merchant", "requirements"],
    });
    account = created.id;
    await save(gymId, { stripe_connect_id: account, stripe_connect_via: "onboarding", stripe_connect_ready: false, stripe_connect_name: o.gymName, stripe_connect_due: [] });
    await forgetOldStripeIds(gymId);
  }
  const link = await stripe.v2.core.accountLinks.create({
    account,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        refresh_url: `${siteUrl()}/api/stripe/connect/refresh`,
        return_url: `${siteUrl()}/admin/settings/connections?stripe=back`,
      },
    },
  });
  return link.url;
}

/** Stripe's "connect your existing account" page. The state code ties the answer back to this gym and owner. */
export async function oauthLink(gymId: string, userId: string) {
  if (!oauthReady()) throw new BillingError("Connecting an existing Stripe account isn't switched on yet.");
  const g = await gymStripe(gymId);
  if (g.direct) throw new BillingError("This gym already takes payments with the platform's own Stripe account.");
  if (g.account && g.ready) throw new BillingError("This gym already has a Stripe account connected. Disconnect it first.");
  const state = randomBytes(24).toString("base64url");
  const admin = supabaseAdmin();
  await admin.from("stripe_connect_states").delete().lt("created_at", new Date(Date.now() - 3_600_000).toISOString());
  await admin.from("stripe_connect_states").insert({ state, gym_id: gymId, user_id: userId });
  const q = new URLSearchParams({
    response_type: "code", client_id: process.env.STRIPE_CONNECT_CLIENT_ID!, scope: "read_write", state,
    redirect_uri: `${siteUrl()}/api/stripe/connect/oauth`,
  });
  return `${CONNECT_BASE()}/oauth/authorize?${q}`;
}

/** Back from Stripe with a one-time code: swap it for the account id. Only the owner who started it can finish it. */
export async function finishOauth(code: string, state: string, userId: string) {
  const admin = supabaseAdmin();
  const { data: st } = await admin.from("stripe_connect_states").delete().eq("state", state).select("gym_id, user_id, created_at").maybeSingle();
  if (!st || st.user_id !== userId || Date.now() - new Date(st.created_at).getTime() > 3_600_000) throw new BillingError("That link expired. Press Connect again.");
  const res = await fetch(`${CONNECT_BASE()}/oauth/token`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code }),
  });
  const j = (await res.json().catch(() => ({}))) as { stripe_user_id?: string; error_description?: string };
  if (!res.ok || !j.stripe_user_id) throw new BillingError(j.error_description || "Stripe didn't accept the connection. Try again.");
  const before = await gymStripe(st.gym_id);
  await save(st.gym_id, { stripe_connect_id: j.stripe_user_id, stripe_connect_via: "oauth", stripe_connect_ready: false, stripe_connect_due: [] });
  if (before.account !== j.stripe_user_id) await forgetOldStripeIds(st.gym_id);
  await admin.from("platform_audit").insert({ actor: userId, gym_id: st.gym_id, action: "stripe_connected", detail: { via: "oauth" } });
  await refreshConnect(st.gym_id);
  return st.gym_id as string;
}

const LOST_ACCESS = "The Stripe account was disconnected in Stripe. Connect it again.";

/** Ask Stripe whether the gym's account can take cards yet, and what it still needs. */
export async function refreshConnect(gymId: string) {
  const g = await gymStripe(gymId);
  if (!g.account) return g;
  const stripe = platform();
  let ready = false; let name: string | null = g.name; let due: string[] = [];
  try {
    const a = await stripe.v2.core.accounts.retrieve(g.account, { include: ["configuration.merchant", "requirements"] });
    // an older account (connected through OAuth) may have no v2 merchant settings: ask the v1 API instead
    if (!a.configuration?.merchant) throw new Error("no v2 merchant configuration");
    ready = a.configuration?.merchant?.capabilities?.card_payments?.status === "active";
    name = a.display_name ?? name;
    due = (a.requirements?.entries ?? []).filter((e) => e.minimum_deadline?.status === "currently_due" || e.minimum_deadline?.status === "past_due")
      .map((e) => e.description ?? "More details").slice(0, 8);
  } catch {
    // accounts connected through OAuth (older Stripe accounts) answer on the v1 API
    try {
      const a = await stripe.accounts.retrieve(g.account);
      ready = !!a.charges_enabled;
      name = a.settings?.dashboard?.display_name || a.business_profile?.name || name;
      due = (a.requirements?.currently_due ?? []).slice(0, 8);
    } catch (e) {
      // the gym removed the app inside Stripe: Stripe no longer lets us see (or charge on) the account
      const err = e as { statusCode?: number; code?: string };
      if (err.code !== "account_invalid" && err.statusCode !== 403) throw e;
      ready = false;
      due = [LOST_ACCESS];
    }
  }
  await save(gymId, { stripe_connect_ready: ready, stripe_connect_name: name, stripe_connect_due: due });
  return { ...g, ready, name, due };
}

/** Unlink the gym's Stripe account. Refused while memberships are billed through it, so nobody's billing breaks silently. */
export async function disconnect(gymId: string, actor: string) {
  const g = await gymStripe(gymId);
  if (!g.account) return;
  const admin = supabaseAdmin();
  const { count } = await admin.from("memberships").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("billing", "stripe").in("status", ["active", "past_due", "frozen", "pending"]);
  if (count) throw new BillingError(`${count} membership${count === 1 ? " is" : "s are"} billed through this Stripe account. Cancel or move them first, or contact support.`);
  if (g.via === "oauth" && process.env.STRIPE_CONNECT_CLIENT_ID) {
    await fetch(`${CONNECT_BASE()}/oauth/deauthorize`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: process.env.STRIPE_CONNECT_CLIENT_ID, stripe_user_id: g.account }),
    }).catch(() => null);
  }
  await save(gymId, { stripe_connect_id: null, stripe_connect_via: null, stripe_connect_ready: false, stripe_connect_name: null, stripe_connect_due: [] });
  await forgetOldStripeIds(gymId);
  await admin.from("platform_audit").insert({ actor, gym_id: gymId, action: "stripe_disconnected", detail: { via: g.via } });
}

/** A webhook said the account changed or was disconnected on Stripe's side. */
export async function onAccountEvent(account: string, kind: "updated" | "deauthorized") {
  const admin = supabaseAdmin();
  const { data } = await admin.from("gym_accounts").select("gym_id").eq("stripe_connect_id", account).maybeSingle();
  if (!data) return;
  if (kind === "deauthorized") {
    await save(data.gym_id, { stripe_connect_ready: false, stripe_connect_due: [LOST_ACCESS] });
    await admin.from("platform_audit").insert({ gym_id: data.gym_id, action: "stripe_deauthorized" });
  } else await refreshConnect(data.gym_id);
}
