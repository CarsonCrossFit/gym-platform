"use server";
import { revalidatePath } from "next/cache";
import { randomBytes } from "crypto";
import { requireContext, ADMIN, DESK } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { friendlyStripeError, getStripe, syncPlanToStripe, gymOpts, stripeMode, cardsReady } from "@/lib/stripe";
import * as B from "@/lib/billing";
import { PLAN_KINDS } from "@/lib/billing-rules";

type R = { error?: string; ok?: string };

async function run<T>(fn: () => Promise<T>, okMsg?: string): Promise<R & { data?: T }> {
  try {
    const data = await fn();
    return { ok: okMsg ?? "Done.", data };
  } catch (e) {
    return { error: friendlyStripeError(e) };
  }
}

/** Loads a membership only if it belongs to the signed-in staff member's gym. */
async function ownMembership(gymId: string, id: string) {
  const { data } = await supabaseAdmin().from("memberships").select("id, gym_id, person_id").eq("id", id).single();
  if (!data || data.gym_id !== gymId) throw new Error("Membership not found.");
  return data;
}
async function ownPerson(gymId: string, id: string) {
  const { data } = await supabaseAdmin().from("people").select("id, gym_id").eq("id", id).single();
  if (!data || data.gym_id !== gymId) throw new Error("Person not found.");
  return data;
}

const cents = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const int = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : Math.max(0, Math.round(Number(s))) || null;
};

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

export async function savePlan(_: unknown, fd: FormData): Promise<R & { id?: string }> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const id = String(fd.get("id") || "");
  const kind = String(fd.get("kind") || "recurring");
  const kindDef = PLAN_KINDS.find((k) => k.value === kind);
  if (!kindDef) return { error: "Pick a plan type." };
  const name = String(fd.get("name") || "").trim();
  if (!name) return { error: "Give the plan a name." };
  const interval = kindDef.recurring ? String(fd.get("interval") || "month") : "once";
  const row = {
    gym_id: ctx.gymId, name, kind, interval,
    description: String(fd.get("description") || "").trim() || null,
    price_cents: cents(fd.get("price")),
    signup_fee_cents: cents(fd.get("signup_fee")),
    sessions_per_week: kind === "per_week" ? int(fd.get("sessions_per_week")) : null,
    pack_size: kind === "pack" ? int(fd.get("pack_size")) : null,
    pack_expires_days: kindDef.recurring ? null : int(fd.get("pack_expires_days")),
    contract_months: kindDef.recurring ? int(fd.get("contract_months")) : null,
    sibling_discount_pct: Math.min(100, int(fd.get("sibling_discount_pct")) ?? 0),
    allowed_programs: fd.getAll("programs").map(String),
    visible_online: fd.get("visible_online") === "on",
    is_active: fd.get("is_active") === "on",
  };
  if (kind === "per_week" && !row.sessions_per_week) return { error: "How many classes per week?" };
  if (kind === "pack" && !row.pack_size) return { error: "How many classes are in the pack?" };
  const q = id ? supabase.from("plans").update(row).eq("id", id).eq("gym_id", ctx.gymId) : supabase.from("plans").insert(row);
  const { data, error } = await q.select("id").single();
  if (error) return { error: error.code === "23505" ? "There's already a plan with that name." : error.message };
  let msg = "Saved.";
  try {
    const r = await syncPlanToStripe(data.id);
    msg = "skipped" in r ? "Saved. It will be added to Stripe once card payments are connected." : "Saved and synced to Stripe.";
  } catch (e) {
    msg = `Saved here, but Stripe sync failed: ${friendlyStripeError(e)}`;
  }
  revalidatePath("/admin/billing", "layout");
  return { ok: msg, id: data.id };
}

export async function syncAllPlans(): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (!(await cardsReady(ctx.gymId))) return { error: "Connect Stripe first." };
  const { data } = await supabaseAdmin().from("plans").select("id").eq("gym_id", ctx.gymId).eq("is_active", true);
  let n = 0;
  for (const p of data ?? []) { try { await syncPlanToStripe(p.id); n++; } catch { /* reported below */ } }
  revalidatePath("/admin/billing/plans");
  return n === (data?.length ?? 0) ? { ok: `${n} plans synced to Stripe.` } : { error: `${n} of ${data?.length} plans synced. Open the others to see why.` };
}

// ---------------------------------------------------------------------------
// Promo codes
// ---------------------------------------------------------------------------

export async function createPromo(_: unknown, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const code = String(fd.get("code") || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (code.length < 3) return { error: "Codes need at least 3 letters or numbers." };
  const type = String(fd.get("type"));
  const percent = type === "percent" ? int(fd.get("percent")) : null;
  const amount = type === "amount" ? cents(fd.get("amount")) : null;
  if (type === "percent" && (!percent || percent > 100)) return { error: "Percent off must be 1 to 100." };
  if (type === "amount" && !amount) return { error: "Enter the dollar amount off." };
  const duration = String(fd.get("duration") || "once") as "once" | "forever" | "repeating";
  const months = duration === "repeating" ? int(fd.get("months")) : null;
  if (duration === "repeating" && !months) return { error: "For how many months?" };
  const max = int(fd.get("max"));
  const expires = String(fd.get("expires") || "") || null;
  const admin = supabaseAdmin();
  let couponId: string | null = null, promoId: string | null = null;
  const stripe = getStripe();
  try {
    if (stripe) {
      const c = await stripe.coupons.create({
        ...(percent ? { percent_off: percent } : { amount_off: amount!, currency: "usd" }),
        duration, ...(months ? { duration_in_months: months } : {}), name: code, metadata: { gym_id: ctx.gymId },
      }, await gymOpts(ctx.gymId));
      const p = await stripe.promotionCodes.create({
        promotion: { type: "coupon", coupon: c.id }, code,
        ...(max ? { max_redemptions: max } : {}),
        ...(expires ? { expires_at: Math.floor(new Date(`${expires}T23:59:59`).getTime() / 1000) } : {}),
        metadata: { gym_id: ctx.gymId },
      }, await gymOpts(ctx.gymId));
      couponId = c.id; promoId = p.id;
    }
  } catch (e) {
    return { error: friendlyStripeError(e) };
  }
  const { error } = await admin.from("promo_codes").insert({
    gym_id: ctx.gymId, code, percent_off: percent, amount_off_cents: amount, duration, duration_months: months,
    max_redemptions: max, expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
    stripe_coupon_id: couponId, stripe_promo_id: promoId, created_by: ctx.userId,
  });
  if (error) return { error: error.code === "23505" ? "That code already exists." : error.message };
  revalidatePath("/admin/billing/promos");
  return { ok: stripe ? `${code} is live in checkout.` : `${code} saved. It goes live once Stripe is connected.` };
}

export async function togglePromo(id: string, active: boolean): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("promo_codes").select("*").eq("id", id).eq("gym_id", ctx.gymId).single();
  if (!p) return { error: "Not found." };
  const stripe = getStripe();
  try { if (stripe && p.stripe_promo_id) await stripe.promotionCodes.update(p.stripe_promo_id, { active }, await gymOpts(ctx.gymId)); } catch (e) { return { error: friendlyStripeError(e) }; }
  await admin.from("promo_codes").update({ is_active: active }).eq("id", id);
  revalidatePath("/admin/billing/promos");
  return { ok: active ? "Turned on." : "Turned off." };
}

// ---------------------------------------------------------------------------
// Failed payments
// ---------------------------------------------------------------------------

/** The member's secure update-card link (made if missing). */
export async function updateLinkFor(membershipId: string): Promise<R & { link?: string; phone?: string | null; name?: string }> {
  const ctx = await requireContext(DESK);
  await ownMembership(ctx.gymId, membershipId);
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("memberships").select("update_card_token, person_id, payer_person_id").eq("id", membershipId).single();
  let token = m?.update_card_token;
  if (!token) {
    token = randomBytes(24).toString("base64url");
    await admin.from("memberships").update({ update_card_token: token }).eq("id", membershipId);
  }
  const { data: p } = await admin.from("people").select("first_name, phone").eq("id", m!.payer_person_id ?? m!.person_id).single();
  return { ok: "Link ready.", link: B.updateCardUrl(token), phone: p?.phone ?? null, name: p?.first_name };
}

export async function simulateDunningDay(membershipId: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (stripeMode() === "live") return { error: "Only available in test mode." };
  await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => B.simulateDunningDay(membershipId));
  revalidatePath("/admin", "layout");
  if (r.error) return r;
  const d = r.data!;
  return { ok: `Now day ${d.day} of the failed-payment follow-up.${d.labels.length ? ` Ran: ${d.labels.join("; ")}.` : " Nothing new was due today."}` };
}

// ---------------------------------------------------------------------------
// Member billing actions (profile Billing tab)
// ---------------------------------------------------------------------------

export async function sellPlanAction(personId: string, planId: string, method: B.SaleMethod): Promise<R & { checkoutUrl?: string }> {
  const ctx = await requireContext(DESK);
  await ownPerson(ctx.gymId, personId);
  const r = await run(() => B.sellPlan({ personId, planId, method, actor: ctx.userId, returnPath: `/admin/people/${personId}?tab=billing` }));
  revalidatePath(`/admin/people/${personId}`);
  if (r.error) return r;
  if (r.data && "checkoutUrl" in r.data) return { ok: "Checkout ready.", checkoutUrl: r.data.checkoutUrl };
  return { ok: method === "comp" ? "Comped membership added." : method === "card_on_file" ? "Charged and started." : "Recorded and started." };
}

export async function freezeAction(membershipId: string, startDate: string, weeks: number, reason: string, feeDollars: string, force: boolean): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => B.freezeMembership({ membershipId, startDate, weeks, reason, feeCents: feeDollars ? Math.round(Number(feeDollars) * 100) : 0, actor: ctx.userId, force }));
  revalidatePath(`/admin/people/${m.person_id}`);
  const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return r.error ? r : { ok: `Frozen ${nice(r.data!.start)} to ${nice(r.data!.end)}.` };
}

export async function endFreezeAction(membershipId: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => B.endFreeze(membershipId, ctx.userId), "Freeze ended. Billing resumes.");
  revalidatePath(`/admin/people/${m.person_id}`);
  return r;
}

export async function cancelAction(membershipId: string, when: "now" | "period_end", reason: string, comment: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  if (!reason) return { error: "Pick a reason." };
  const r = await run(() => B.cancelMembership(membershipId, { when, reason, comment, actor: ctx.userId }));
  revalidatePath(`/admin/people/${m.person_id}`);
  return r.error ? r : { ok: when === "now" ? "Cancelled." : `Cancels on ${r.data!.effective}.` };
}

export async function undoCancelAction(membershipId: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => B.undoCancel(membershipId, ctx.userId), "Cancellation undone.");
  revalidatePath(`/admin/people/${m.person_id}`);
  return r;
}

export async function previewChangeAction(membershipId: string, planId: string) {
  const ctx = await requireContext(DESK);
  await ownMembership(ctx.gymId, membershipId);
  return run(() => B.previewPlanChange(membershipId, planId), "Preview ready.");
}

export async function changePlanAction(membershipId: string, planId: string, prorationDate: number): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => B.changePlan(membershipId, planId, prorationDate, ctx.userId), "Plan changed.");
  revalidatePath(`/admin/people/${m.person_id}`);
  return r;
}

// --- billing adjustments (front desk and up) ---
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
async function adjust<T>(membershipId: string, fn: (actor: string) => Promise<T>, ok: (d: T) => string): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const r = await run(() => fn(ctx.userId));
  revalidatePath(`/admin/people/${m.person_id}`);
  return r.error ? r : { ok: ok(r.data as T) };
}
export async function moveBillDateAction(membershipId: string, date: string, reason: string): Promise<R> {
  return adjust(membershipId, (actor) => B.moveBillDate({ membershipId, date, reason: reason.trim() || undefined, actor }), (d) => `Next bill moved to ${nice(d.to)}. Nothing is charged before then.`);
}
export async function extendAction(membershipId: string, days: number, reason: string): Promise<R> {
  return adjust(membershipId, (actor) => B.extendMembership({ membershipId, days, reason: reason.trim() || undefined, actor }), (d) => d.kind === "bill" ? `Added ${days} free days. Next bill ${nice(d.to)}.` : `Added ${days} days. Now ends ${nice(d.to)}.`);
}
export async function customPriceAction(membershipId: string, dollars: string, reason: string): Promise<R> {
  const c = cents(dollars);
  if (!String(dollars).trim()) return { error: "Enter the new price." };
  return adjust(membershipId, (actor) => B.setCustomPrice({ membershipId, cents: c, reason: reason.trim() || undefined, actor }), () => `New price ${B.moneyStr(c)} starts at the next bill.`);
}
export async function editFreezeAction(membershipId: string, endDate: string): Promise<R> {
  return adjust(membershipId, (actor) => B.editFreeze({ membershipId, endDate, actor }), (d) => `Freeze now ends ${nice(d.to)}. Billing restarts then.`);
}
export async function adjustPackAction(membershipId: string, classesDelta: number, endDate: string, reason: string): Promise<R> {
  return adjust(membershipId, (actor) => B.adjustPack({ membershipId, classesDelta, endDate: endDate || null, reason: reason.trim() || undefined, actor }),
    (d) => `${d.left == null ? "" : `${d.left} class${d.left === 1 ? "" : "es"} left. `}${d.end ? `Expires ${nice(d.end)}.` : "No expiry."}`);
}
export async function setEndDateAction(membershipId: string, date: string): Promise<R> {
  return adjust(membershipId, (actor) => B.setEndDate({ membershipId, date: date || null, actor }), () => date ? `Membership ends ${nice(date)}. No bills after that.` : "End date removed. It keeps going.");
}

export async function refundAction(paymentId: string, amountDollars: string, reason: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const { data: p } = await supabaseAdmin().from("payments").select("gym_id, person_id").eq("id", paymentId).single();
  if (!p || p.gym_id !== ctx.gymId) return { error: "Payment not found." };
  if (!reason.trim()) return { error: "Add a reason (it goes in the audit log)." };
  const r = await run(() => B.refundPayment({ paymentId, amountCents: Math.round(Number(amountDollars) * 100), reason: reason.trim(), actor: ctx.userId }), "Refunded.");
  revalidatePath(`/admin/people/${p.person_id}`);
  return r;
}

export async function creditAction(personId: string, amountDollars: string, reason: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  await ownPerson(ctx.gymId, personId);
  const amt = Math.round(Number(amountDollars) * 100);
  if (!amt || amt < 0) return { error: "Enter an amount." };
  if (!reason.trim()) return { error: "Add a reason." };
  const r = await run(() => B.addAccountCredit({ personId, amountCents: amt, reason: reason.trim(), actor: ctx.userId }), "Credit added. It comes off their next bill.");
  revalidatePath(`/admin/people/${personId}`);
  return r;
}

export async function recordCashAction(membershipId: string, method: "cash" | "check", amountDollars: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const m = await ownMembership(ctx.gymId, membershipId);
  const amt = Math.round(Number(amountDollars) * 100);
  if (!amt) return { error: "Enter the amount." };
  const r = await run(() => B.recordManualPayment({ membershipId, method, amountCents: amt, actor: ctx.userId }), "Payment recorded.");
  revalidatePath(`/admin/people/${m.person_id}`);
  return r;
}

export async function updateCardLinkForPerson(personId: string): Promise<R & { url?: string }> {
  const ctx = await requireContext(DESK);
  await ownPerson(ctx.gymId, personId);
  const r = await run(() => B.createUpdateCardSession({ personId, returnPath: `/admin/people/${personId}?tab=billing` }));
  return r.error ? r : { ok: "Ready.", url: r.data };
}
