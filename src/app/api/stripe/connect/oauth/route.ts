import { NextResponse } from "next/server";
import { getContext } from "@/lib/context";
import { finishOauth } from "@/lib/stripe-connect";
import { friendlyStripeError } from "@/lib/stripe";
import { siteUrl } from "@/lib/site";

// Stripe sends the owner back here after "connect my existing Stripe account".
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(`${siteUrl()}/admin/settings/connections?${q}`);
  const ctx = await getContext();
  if (!ctx || ctx.role !== "owner" || ctx.support) return NextResponse.redirect(`${siteUrl()}/login`);
  const err = url.searchParams.get("error");
  if (err) return back(`stripe=error&msg=${encodeURIComponent(url.searchParams.get("error_description") || "The connection was cancelled.")}`);
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (!code || !state) return back("stripe=error&msg=Missing%20code");
  try {
    await finishOauth(code, state, ctx.userId);
    return back("stripe=connected");
  } catch (e) {
    return back(`stripe=error&msg=${encodeURIComponent(friendlyStripeError(e))}`);
  }
}
