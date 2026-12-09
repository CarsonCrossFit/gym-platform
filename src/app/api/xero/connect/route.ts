import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { getContext } from "@/lib/context";
import { xeroAuthorizeUrl, xeroConfigured } from "@/lib/xero";
import { siteUrl } from "@/lib/site";

// Owner presses "Connect Xero": send them to Xero's consent screen with a one-time state value.
export async function GET() {
  const back = (msg: string) => NextResponse.redirect(`${siteUrl()}/admin/settings/xero?msg=${encodeURIComponent(msg)}`);
  const ctx = await getContext();
  if (!ctx) return NextResponse.redirect(`${siteUrl()}/login`);
  if (ctx.role !== "owner") return back("Only the owner can connect Xero.");
  if (!xeroConfigured()) return back("Add the Xero keys in Vercel first (steps below).");
  const state = crypto.randomBytes(24).toString("hex");
  const res = NextResponse.redirect(xeroAuthorizeUrl(state));
  res.cookies.set("xero_state", `${state}.${ctx.gymId}`, { httpOnly: true, secure: siteUrl().startsWith("https://"), sameSite: "lax", path: "/api/xero", maxAge: 600 });
  return res;
}
