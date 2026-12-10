"use server";
import { revalidatePath } from "next/cache";
import { requireContext, DESK, ADMIN } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { requireStripe, ensureCustomer, gymOpts, friendlyStripeError, BillingError, withGymStripe, platformFee, cardsReady } from "@/lib/stripe";
import { chargeOneOff, recordPaymentIntent } from "@/lib/billing";
import { siteUrl } from "@/lib/site";

export type R = { error?: string; ok?: string };
export type CartLine = { variant: string; qty: number };
type Blocked = { ok?: boolean; code?: string; message?: string; order_id?: string; number?: number; total_cents?: number; status?: string };
const refresh = () => { revalidatePath("/admin/store"); revalidatePath("/app/store"); };

/**
 * Front-desk sale. Cash, card reader (recorded) and free are done in one step.
 * Card on file is charged through Stripe right away; "New card" opens Stripe Checkout.
 * If a card is declined the order is cancelled and the stock goes back.
 */
export async function sell(cart: CartLine[], personId: string | null, method: string, note?: string): Promise<R & { orderId?: string; number?: number; checkoutUrl?: string; total?: number }> {
  const ctx = await requireContext(DESK);
  if (["card_on_file", "new_card"].includes(method) && !(await cardsReady(ctx.gymId))) {
    return { error: "Card payments need Stripe connected (Settings > Connections). Use cash or the card reader for now." };
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("store_checkout", { p_gym: ctx.gymId, p_person: personId, p_items: cart, p_method: method, p_source: "pos", p_note: note ?? null });
  if (error) return { error: error.message };
  const r = data as Blocked;
  if (r.ok === false || r.code) return { error: r.message ?? "That didn't work." };
  const orderId = r.order_id!, number = r.number!, total = r.total_cents!;
  const admin = supabaseAdmin();
  const fail = async (msg: string) => { await supabase.rpc("store_cancel_order", { p_order: orderId, p_refund: false, p_reason: "card declined" }); refresh(); return { error: msg }; };

  if (method === "card_on_file") {
    try {
      const pi = await chargeOneOff(personId!, total, `Store order #${number}`, null, ctx.userId);
      const pid = await withGymStripe(ctx.gymId, () => recordPaymentIntent(pi.id, { description: `Store order #${number}`, recordedBy: ctx.userId }));
      await admin.rpc("store_mark_paid", { p_order: orderId, p_payment: pid, p_session: null });
    } catch (e) {
      return fail(e instanceof BillingError ? e.message : friendlyStripeError(e));
    }
  }
  if (method === "new_card") {
    try {
      const stripe = requireStripe();
      const { data: items } = await admin.from("order_items").select("name, qty, unit_cents").eq("order_id", orderId);
      const customer = personId ? (await ensureCustomer(personId)).customerId : undefined;
      const s = await stripe.checkout.sessions.create({
        mode: "payment", customer,
        line_items: (items ?? []).map((i) => ({ quantity: i.qty, price_data: { currency: "usd", unit_amount: i.unit_cents, product_data: { name: i.name } } })),
        payment_intent_data: { metadata: { gym_id: ctx.gymId, person_id: personId ?? "", kind: "store", order_id: orderId, description: `Store order #${number}` }, ...(await platformFee(ctx.gymId, (items ?? []).reduce((t, i) => t + i.qty * i.unit_cents, 0))) },
        metadata: { kind: "store", order_id: orderId },
        success_url: `${siteUrl()}/admin/store/paid?order=${orderId}&session={CHECKOUT_SESSION_ID}`,
        cancel_url: `${siteUrl()}/admin/store/paid?order=${orderId}&cancelled=1`,
      }, await gymOpts(ctx.gymId));
      await admin.from("orders").update({ stripe_session_id: s.id }).eq("id", orderId);
      refresh();
      return { ok: "Opening card checkout…", orderId, number, total, checkoutUrl: s.url ?? undefined };
    } catch (e) {
      return fail(friendlyStripeError(e));
    }
  }
  refresh();
  const label = r.status === "tab" ? "Charged to their account" : r.status === "preorder" ? "Pre-order saved" : "Paid";
  return { ok: `${label}. Order #${number}.`, orderId, number, total };
}

/** Back from Stripe Checkout ("New card"): confirm the payment and finish the order. */
export async function finishCardCheckout(orderId: string, sessionId: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const stripe = requireStripe();
  const admin = supabaseAdmin();
  const { data: o } = await admin.from("orders").select("id, gym_id, number, status, stripe_session_id").eq("id", orderId).single();
  if (!o || o.gym_id !== ctx.gymId) return { error: "Order not found." };
  if (o.status !== "awaiting_payment") return { ok: `Order #${o.number} is already done.` };
  const s = await stripe.checkout.sessions.retrieve(sessionId, {}, await gymOpts(ctx.gymId));
  if (s.id !== o.stripe_session_id || s.payment_status !== "paid") return { error: "The card payment didn't finish. Try again or take cash." };
  const pid = await withGymStripe(ctx.gymId, () => recordPaymentIntent(String(s.payment_intent), { description: `Store order #${o.number}`, recordedBy: ctx.userId }));
  await admin.rpc("store_mark_paid", { p_order: o.id, p_payment: pid, p_session: s.id });
  refresh();
  return { ok: `Paid by card. Order #${o.number}.` };
}

export async function cancelOrder(orderId: string, refund: boolean, reason?: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const admin = supabaseAdmin();
  const { data: o } = await admin.from("orders").select("id, gym_id, method, status, total_cents, payment_id, payments(stripe_payment_intent_id)").eq("id", orderId).single();
  if (!o || o.gym_id !== ctx.gymId) return { error: "Order not found." };
  const pi = (o.payments as unknown as { stripe_payment_intent_id: string | null } | null)?.stripe_payment_intent_id;
  if (refund && pi) {
    try { const stripe = requireStripe(); await stripe.refunds.create({ payment_intent: pi }, await gymOpts(ctx.gymId)); await withGymStripe(ctx.gymId, () => recordPaymentIntent(pi)); }
    catch (e) { return { error: friendlyStripeError(e) }; }
  } else if (refund && o.payment_id) {
    await admin.from("payments").update({ status: "refunded", refunded_cents: o.total_cents }).eq("id", o.payment_id);
  }
  const { data, error } = await supabase.rpc("store_cancel_order", { p_order: orderId, p_refund: refund, p_reason: reason ?? null });
  if (error) return { error: error.message };
  const r = data as Blocked;
  if (r.code) return { error: r.message };
  refresh();
  return { ok: refund ? (o.method === "cash" ? "Refunded. Give back the cash; stock is back on the shelf." : "Refunded. Stock is back on the shelf.") : "Cancelled. Stock is back on the shelf." };
}

export async function pickup(orderId: string, method?: string): Promise<R> {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("store_pickup", { p_order: orderId, p_method: method ?? null });
  if (error) return { error: error.message };
  const r = data as Blocked;
  if (r.code) return { error: r.message };
  refresh();
  return { ok: "Marked picked up." };
}

export async function adjustStock(variantId: string, amount: number, mode: "restock" | "count"): Promise<R> {
  await requireContext(DESK);
  if (!Number.isInteger(amount) || (mode === "restock" && amount === 0) || (mode === "count" && amount < 0)) return { error: "Enter a whole number." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("store_adjust_stock", { p_variant: variantId, p_delta: amount, p_reason: mode, p_note: null });
  if (error) return { error: error.message };
  refresh();
  return { ok: mode === "count" ? "Count saved." : "Stock added." };
}

const int = (v: FormDataEntryValue | null) => { const n = Number(String(v ?? "").trim()); return Number.isFinite(n) ? Math.round(n) : null; };
const cents = (v: FormDataEntryValue | null) => { const t = String(v ?? "").replace(/[$,\s]/g, ""); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN; };

/**
 * Create or edit a product. Variants come as lines "label | stock | price" (price optional),
 * e.g. "S | 6", "M | 8", "XL | 4 | 30". One line "One size | 24" for items without sizes.
 */
export async function saveProduct(_: R | null, fd: FormData): Promise<R & { id?: string }> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const id = String(fd.get("id") ?? "") || null;
  const name = String(fd.get("name") ?? "").trim();
  const price = cents(fd.get("price"));
  const sale = cents(fd.get("sale_price"));
  if (!name) return { error: "Give the product a name." };
  if (price == null || Number.isNaN(price)) return { error: "Enter a price, like 28 or 3.50." };
  if (Number.isNaN(sale)) return { error: "The sale price should be a number, like 22." };
  const lines = String(fd.get("variants") ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const variants: { label: string; stock: number; price_cents: number | null }[] = [];
  for (const l of lines.length ? lines : ["One size | 0"]) {
    const [label, stock, p] = l.split("|").map((x) => x.trim());
    const st = stock ? Number(stock) : 0;
    const pc = p ? cents(p) : null;
    if (!label) return { error: `Each size line needs a name: "${l}".` };
    if (!Number.isInteger(st)) return { error: `Stock should be a whole number: "${l}".` };
    if (pc !== null && Number.isNaN(pc)) return { error: `The price on "${l}" isn't a number.` };
    if (variants.some((v) => v.label.toLowerCase() === label.toLowerCase())) return { error: `"${label}" is listed twice.` };
    variants.push({ label, stock: st, price_cents: pc });
  }
  const row = {
    gym_id: ctx.gymId, name, category: String(fd.get("category") ?? "other"), description: String(fd.get("description") ?? "").trim() || null,
    photo_url: String(fd.get("photo_url") ?? "").trim() || null, price_cents: price, sale_price_cents: sale,
    sale_ends_on: String(fd.get("sale_ends_on") ?? "") || null, low_stock_at: Math.max(0, int(fd.get("low_stock_at")) ?? 3),
    track_stock: fd.get("track_stock") === "on", preorder: fd.get("preorder") === "on", preorder_note: String(fd.get("preorder_note") ?? "").trim() || null,
    visible_in_app: fd.get("visible_in_app") === "on", tab_ok: fd.get("tab_ok") === "on", is_active: fd.get("is_active") !== "off",
  };
  if (row.photo_url && !/^https:\/\//.test(row.photo_url)) return { error: "The photo link should start with https://" };
  const { data: saved, error } = id
    ? await supabase.from("products").update(row).eq("id", id).select("id").single()
    : await supabase.from("products").insert(row).select("id").single();
  if (error || !saved) return { error: error?.message ?? "Couldn't save." };
  const { data: existing } = await supabase.from("product_variants").select("id, label, stock").eq("product_id", saved.id);
  const byLabel = new Map((existing ?? []).map((v) => [v.label.toLowerCase(), v]));
  let order = 0;
  for (const v of variants) {
    order++;
    const ex = byLabel.get(v.label.toLowerCase());
    if (ex) {
      await supabase.from("product_variants").update({ price_cents: v.price_cents, sort_order: order, is_active: true, size: v.label.split("/")[0].trim() }).eq("id", ex.id);
      if (v.stock !== ex.stock) await supabase.rpc("store_adjust_stock", { p_variant: ex.id, p_delta: v.stock, p_reason: "count", p_note: "Edited product" });
      byLabel.delete(v.label.toLowerCase());
    } else {
      const { data: nv } = await supabase.from("product_variants").insert({ gym_id: ctx.gymId, product_id: saved.id, label: v.label, size: v.label.split("/")[0].trim(), stock: 0, price_cents: v.price_cents, sort_order: order }).select("id").single();
      if (nv && v.stock) await supabase.rpc("store_adjust_stock", { p_variant: nv.id, p_delta: v.stock, p_reason: "restock", p_note: "New product" });
    }
  }
  for (const gone of byLabel.values()) await supabase.from("product_variants").update({ is_active: false }).eq("id", gone.id);
  refresh();
  return { ok: "Saved.", id: saved.id };
}

export async function archiveProduct(id: string, active: boolean): Promise<R> {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("products").update({ is_active: active }).eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: active ? "Back on sale." : "Taken off sale." };
}

export async function saveStoreSettings(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("gym_settings").update({
    rules: { ...ctx.settings.rules, store_tab_enabled: fd.get("store_tab_enabled") === "on", store_app_enabled: fd.get("store_app_enabled") === "on" },
  }).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin", "layout"); revalidatePath("/app", "layout");
  return { ok: "Saved." };
}

export async function billTabsNow(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: tz });
  const { data, error } = await supabase.rpc("bill_store_tabs", { p_gym: ctx.gymId, p_through: today });
  if (error) return { error: error.message };
  refresh(); revalidatePath("/admin/billing");
  return { ok: data ? `Billed ${data} account${data === 1 ? "" : "s"}. They show as pending payments in Billing${(await cardsReady(ctx.gymId)) ? " and are charged to the card on file tonight" : " until Stripe is connected"}.` : "No open tabs to bill." };
}
