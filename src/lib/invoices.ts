import "server-only";
import { supabaseServer } from "./supabase/server";

/** Our own invoice number for any payment: Stripe's number when there is one, else the date plus a short code. */
export function invoiceNo(p: { id: string; created_at: string }, stripeNumber?: string | null) {
  if (stripeNumber) return stripeNumber;
  return `${p.created_at.slice(0, 10).replaceAll("-", "")}-${p.id.slice(0, 6).toUpperCase()}`;
}

/** Me plus, for a household adult, everyone in the household (kids they pay for). Same rule as app.my_person_ids(). */
export async function myBillingIds(personId: string | null) {
  if (!personId) return [];
  const supabase = await supabaseServer();
  const { data: me } = await supabase.from("people").select("id, household_id, household_role").eq("id", personId).maybeSingle();
  if (!me?.household_id || me.household_role !== "adult") return [personId];
  const { data: hh } = await supabase.from("people").select("id").eq("household_id", me.household_id).is("archived_at", null);
  return [...new Set([personId, ...(hh ?? []).map((p) => p.id)])];
}

export const METHOD_LABEL: Record<string, string> = { card: "Card", ach: "Bank transfer", cash: "Cash", check: "Check", credit: "Account credit", terminal: "Card (in person)", other: "Other" };
