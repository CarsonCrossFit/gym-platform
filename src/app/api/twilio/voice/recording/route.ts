import { NextResponse } from "next/server";
import { voiceForm, updateCall, refreshCallLog } from "@/lib/calls";

// A recording is ready: a voicemail (kind=vm) or a recorded call (kind=call).
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  if (params.RecordingStatus === "completed" && params.RecordingSid) {
    const sec = Number(params.RecordingDuration ?? 0);
    const vm = new URL(req.url).searchParams.get("kind") === "vm";
    await updateCall(call.id, { recording_sid: params.RecordingSid, recording_sec: sec, ...(vm ? { is_voicemail: sec > 0 } : {}) });
    await refreshCallLog(call.id);
  }
  return new NextResponse(null, { status: 204 });
}
