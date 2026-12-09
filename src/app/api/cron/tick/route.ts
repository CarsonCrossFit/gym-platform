import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/server";
import { crmTick } from "@/lib/crm";
import { runJob } from "@/lib/monitor";

// Called every 5 minutes by the database (pg_cron + pg_net) with the key it keeps in app_keys,
// or by Vercel Cron with CRON_SECRET. Sends due intro reminders, marks intro no-shows,
// applies referral rewards and delivers notifications.
export async function POST(req: Request) {
  if (!(await allowed(req))) return new NextResponse("Unauthorized", { status: 401 });
  const out = await runJob("tick", crmTick);
  return NextResponse.json({ ok: !("error" in (out as object)), ...(out as object) });
}
export const GET = POST;

async function allowed(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) return true;
  const key = req.headers.get("x-tick-key");
  if (!key) return false;
  const { data } = await supabaseAdmin().from("app_keys").select("value").eq("name", "tick_key").maybeSingle();
  const want = data?.value as string | undefined;
  return !!want && want.length === key.length && timingSafeEqual(Buffer.from(want), Buffer.from(key));
}
