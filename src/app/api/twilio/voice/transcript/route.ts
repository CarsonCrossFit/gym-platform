import { NextResponse } from "next/server";
import { voiceForm, updateCall, refreshCallLog } from "@/lib/calls";

// Twilio wrote out the voicemail.
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  if (params.TranscriptionStatus === "completed" && params.TranscriptionText) {
    await updateCall(call.id, { transcript: params.TranscriptionText.slice(0, 2000) });
    await refreshCallLog(call.id);
  }
  return new NextResponse(null, { status: 204 });
}
