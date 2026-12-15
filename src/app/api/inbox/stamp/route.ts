import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * A tiny fingerprint of the inbox (newest message time, unread and open counts) so an open Messages screen can check
 * every few seconds and only reload when something changed. Row security decides which conversations count.
 */
export async function GET() {
  const supabase = await supabaseServer();
  const [a, b, c] = await Promise.all([
    supabase.from("conversations").select("last_at").order("last_at", { ascending: false }).limit(1),
    supabase.from("conversations").select("id", { count: "exact", head: true }).gt("unread", 0),
    supabase.from("conversations").select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const s = [a.data?.[0]?.last_at ?? "", b.count ?? 0, c.count ?? 0].join("|");
  return NextResponse.json({ s }, { headers: { "cache-control": "no-store" } });
}
