import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

// One-click unsubscribe (List-Unsubscribe-Post) from mail apps. A plain visit goes to the page.
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await supabaseAdmin().rpc("unsubscribe", { p_token: token, p_resubscribe: false });
  return NextResponse.json({ ok: true });
}
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return NextResponse.redirect(new URL(`/u/${token}`, req.url));
}
