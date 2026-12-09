import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Magic links and invites land here; we swap the one-time code for a session.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const rawNext = url.searchParams.get("next") || "/";
  // Only same-site paths, never "//other-site.com" or "https://...".
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/\\") ? rawNext : "/";
  const supabase = await supabaseServer();
  let error: unknown = null;
  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && type) {
    ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as "invite" | "magiclink" | "recovery" | "email" }));
  }
  if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent("That link has expired. Ask for a new one.")}`, url.origin));
  // Someone signed in with Google but no gym has invited that email yet.
  if (code) {
    const { data: { user } } = await supabase.auth.getUser();
    const { count } = await supabase.from("gym_users").select("gym_id", { count: "exact", head: true }).eq("user_id", user?.id ?? "");
    if (!count) {
      await supabase.auth.signOut();
      return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(`No gym has invited ${user?.email ?? "that account"} yet. Ask the front desk to invite this email, or sign in with the email they used.`)}`, url.origin));
    }
  }
  const dest = type === "invite" || type === "recovery" ? "/auth/set-password" : next;
  return NextResponse.redirect(new URL(dest, url.origin));
}
