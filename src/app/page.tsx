import { redirect } from "next/navigation";
import { getContext, homeFor } from "@/lib/context";
import { supabaseAdmin } from "@/lib/supabase/server";

export default async function Home() {
  const ctx = await getContext();
  if (ctx) redirect(homeFor(ctx.role));
  const { count } = await supabaseAdmin().from("gyms").select("id", { count: "exact", head: true });
  redirect(count ? "/login" : "/setup");
}
