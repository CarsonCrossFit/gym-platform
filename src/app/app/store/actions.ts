"use server";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";

/** Member app order: put it on their account (drinks/snacks) or pay at pickup. */
export async function placeOrder(cart: { variant: string; qty: number }[], personId: string, method: "account" | "pay_at_pickup"): Promise<{ error?: string; ok?: string }> {
  const ctx = await requireContext();
  if (ctx.settings.rules.store_app_enabled === false) return { error: "The store isn't open in the app right now." };
  if (method === "account" && ctx.settings.rules.store_tab_enabled === false) return { error: "Charging to your account is turned off. Choose pay at pickup." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("store_checkout", { p_gym: ctx.gymId, p_person: personId, p_items: cart, p_method: method, p_source: "app", p_note: null });
  if (error) return { error: error.message === "Not allowed" ? "You can only order for yourself or your family." : error.message };
  const r = data as { code?: string; message?: string; number?: number; status?: string; order_id?: string };
  if (r.code) return { error: r.message };
  const { count: pre } = await supabase.from("order_items").select("id", { count: "exact", head: true }).eq("order_id", r.order_id!).eq("preorder", true);
  if (pre) { revalidatePath("/app/store"); revalidatePath("/admin/store"); return { ok: `Pre-order #${r.number} saved. We'll let you know when it's in${r.status === "tab" ? "; it's on your account" : "; pay when you pick it up"}.` }; }
  revalidatePath("/app/store"); revalidatePath("/admin/store");
  return { ok: r.status === "tab" ? `Done! Order #${r.number} is on your account. Grab it from the front desk.` : `Order #${r.number} is ready to pick up. Pay at the front desk.` };
}
