import { NextResponse } from "next/server";
import { getContext } from "@/lib/context";
import { onboardingLink } from "@/lib/stripe-connect";
import { friendlyStripeError } from "@/lib/stripe";
import { siteUrl } from "@/lib/site";

// Stripe's sign-up link expired or was reused: make a fresh one and carry on.
export async function GET() {
  const ctx = await getContext();
  if (!ctx || ctx.role !== "owner" || ctx.support) return NextResponse.redirect(`${siteUrl()}/login`);
  try {
    return NextResponse.redirect(await onboardingLink(ctx.gymId, { gymName: ctx.gymName, email: ctx.email }));
  } catch (e) {
    return NextResponse.redirect(`${siteUrl()}/admin/settings/connections?stripe=error&msg=${encodeURIComponent(friendlyStripeError(e))}`);
  }
}
