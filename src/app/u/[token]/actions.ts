"use server";
import { supabaseAdmin } from "@/lib/supabase/server";

export async function setSubscription(token: string, subscribe: boolean) {
  const { data } = await supabaseAdmin().rpc("unsubscribe", { p_token: token, p_resubscribe: subscribe });
  return { ok: !!(data as { ok?: boolean } | null)?.ok };
}
