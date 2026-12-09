import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Magic links and invites land here; we swap the one-time code for a session.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = url.searchParams.get("next") || "/";
  const supabase = await supabaseServer();
  let error: unknown = null;
  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && type) {
    ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as "invite" | "magiclink" | "recovery" | "email" }));
  }
  if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent("That link has expired. Ask for a new one.")}`, url.origin));
  const dest = type === "invite" || type === "recovery" ? "/auth/set-password" : next;
  return NextResponse.redirect(new URL(dest, url.origin));
}
