import { NextResponse } from "next/server";

// Which version of the app is live. Open apps compare it with their own and reload when it changed.
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ v: process.env.NEXT_PUBLIC_BUILD_ID ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
