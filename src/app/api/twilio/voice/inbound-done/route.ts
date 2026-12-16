import { NextResponse } from "next/server";
import { gymVoice, voiceForm, updateCall, voicemailTwiml, twiml } from "@/lib/calls";

// The ringing is over: someone took it (hang up when they're done), or nobody did (voicemail).
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  if (params.DialCallStatus === "completed" || params.DialCallStatus === "answered") {
    await updateCall(call.id, { status: "answered", answered_at: call.answered_at ?? new Date().toISOString(), duration_sec: Number(params.DialCallDuration ?? 0) || null });
    return twiml("<Hangup/>");
  }
  await updateCall(call.id, { status: "voicemail" });
  return twiml(voicemailTwiml(call.id, await gymVoice(call.gym_id)));
}
