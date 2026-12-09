import { NextResponse } from "next/server";
import { runDailyBilling } from "@/lib/billing";
import { supabaseAdmin } from "@/lib/supabase/server";

// Vercel Cron calls this once a day (see vercel.json). Protected by CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  const billing = await runDailyBilling();
  const admin = supabaseAdmin();
  const { data: gyms } = await admin.from("gyms").select("id");
  for (const g of gyms ?? []) await admin.rpc("refresh_member_stats", { p_gym: g.id });
  return NextResponse.json({ ok: true, billing });
}
