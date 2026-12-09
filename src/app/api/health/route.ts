import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

// Public uptime check for monitors like UptimeRobot: 200 when the app and database answer. No data is shown.
export const dynamic = "force-dynamic";
export async function GET() {
  const { error } = await supabaseAdmin().from("gyms").select("id").limit(1);
  return NextResponse.json({ ok: !error, at: new Date().toISOString() }, { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
