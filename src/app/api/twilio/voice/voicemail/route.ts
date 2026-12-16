import { NextResponse } from "next/server";
import { voiceForm, updateCall, refreshCallLog, twiml, say } from "@/lib/calls";

// The caller finished their message (or hung up while recording).
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  const sec = Number(params.RecordingDuration ?? 0);
  if (params.RecordingSid) await updateCall(call.id, { recording_sid: params.RecordingSid, recording_sec: sec, is_voicemail: sec > 0 });
  await refreshCallLog(call.id);
  return twiml(`${say("Thanks. We'll get back to you soon. Goodbye.")}<Hangup/>`);
}
