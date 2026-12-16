import { NextResponse } from "next/server";
import { voiceForm, twiml, say } from "@/lib/calls";

// Played to the member before a recorded call connects (California needs everyone to know).
export async function POST(req: Request) {
  const { ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  return twiml(say("This call may be recorded."));
}
