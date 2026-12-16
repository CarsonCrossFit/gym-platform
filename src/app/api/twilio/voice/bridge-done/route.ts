import { NextResponse } from "next/server";
import { voiceForm, updateCall, whoSpoken, twiml, say } from "@/lib/calls";

// Click to call, step 3: the member hung up, or never answered.
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  if (params.DialCallStatus === "completed" || params.DialCallStatus === "answered") {
    if (params.DialCallDuration) await updateCall(call.id, { duration_sec: Number(params.DialCallDuration) });
    return twiml("<Hangup/>");
  }
  await updateCall(call.id, { status: "they_missed" });
  return twiml(`${say(`${await whoSpoken(call)} didn't answer.`)}<Hangup/>`);
}
