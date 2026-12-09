import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { getContext } from "@/lib/context";
import { completeConnect, syncGym } from "@/lib/xero";
import { siteUrl } from "@/lib/site";

// Xero sends the owner back here after they pick their organisation and allow access.
export async function GET(req: NextRequest) {
  const done = (msg: string, ok = false) => {
    const res = NextResponse.redirect(`${siteUrl()}/admin/settings/xero?${ok ? "ok" : "msg"}=${encodeURIComponent(msg)}`);
    res.cookies.set("xero_state", "", { path: "/api/xero", maxAge: 0 });
    return res;
  };
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return done(p.get("error") === "access_denied" ? "Xero wasn't connected: access was cancelled." : `Xero said: ${p.get("error_description") || p.get("error")}`);
  const [state, gymId] = (req.cookies.get("xero_state")?.value ?? "").split(".");
  const got = p.get("state") ?? "";
  if (!state || state.length !== got.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(got))) return done("That Xero sign-in link expired. Press Connect Xero again.");
  const ctx = await getContext();
  if (!ctx) return NextResponse.redirect(`${siteUrl()}/login`);
  if (ctx.role !== "owner" || ctx.gymId !== gymId) return done("Only the owner can connect Xero.");
  const code = p.get("code");
  if (!code) return done("Xero didn't send a sign-in code. Try again.");
  try {
    const name = await completeConnect(ctx.gymId, ctx.userId, code);
    const r = await syncGym(ctx.gymId).catch(() => null);
    return done(`Connected to ${name}.${r && (r.sent || r.updated) ? ` ${r.message}` : ""}`, true);
  } catch (e) {
    return done(e instanceof Error ? e.message : "Couldn't connect Xero.");
  }
}
