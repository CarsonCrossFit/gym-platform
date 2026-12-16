import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { voiceForm, updateCall, finishCall, FINAL, type CallRow } from "@/lib/calls";
import { twilioForm } from "../../shared";

// Call progress from Twilio.
//  - no ?c: the gym number's own calls (incoming); the call ends -> log it
//  - ?c=&leg=you: click to call, the staff member's phone;  leg=them: the member's phone;  leg=test: a test call
export async function POST(req: Request) {
  const leg = new URL(req.url).searchParams.get("leg");
  if (!leg) {
    const { params, ok, gymId } = await twilioForm(req);
    if (!ok) return new NextResponse("Bad signature", { status: 403 });
    const { data: call } = await supabaseAdmin().from("calls").select("id, gym_id").eq("call_sid", params.CallSid ?? "").maybeSingle();
    if (call && (!gymId || call.gym_id === gymId) && FINAL.includes(params.CallStatus ?? "")) {
      await updateCall(call.id, { ended_at: new Date().toISOString() });
      await finishCall(call.id);
    }
    return new NextResponse(null, { status: 204 });
  }
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  const s = params.CallStatus ?? "";
  const now = new Date().toISOString();
  const patch: Partial<CallRow> = {};
  if (leg === "you" || leg === "test") {
    if (s === "ringing" && call.status === "calling_you") patch.status = "ringing_you";
    if (s === "in-progress" && ["calling_you", "ringing_you"].includes(call.status)) patch.status = "you_answered";
    if (FINAL.includes(s)) {
      patch.ended_at = now;
      if (leg === "test") patch.status = "test";
      else if (["calling_you", "ringing_you"].includes(call.status)) patch.status = s === "failed" ? "failed" : "you_missed";
      else if (["you_answered", "talking", "ringing_them"].includes(call.status)) patch.status = call.answered_at ? "ended" : call.status === "ringing_them" ? "they_missed" : "ended";
    }
    if (Object.keys(patch).length) await updateCall(call.id, patch);
    if (FINAL.includes(s)) await finishCall(call.id);
  } else if (leg === "them") {
    if (s === "in-progress" && !call.answered_at) await updateCall(call.id, { status: "talking", answered_at: now, member_sid: params.CallSid ?? null });
    else if (s === "completed" && call.answered_at) await updateCall(call.id, { status: "ended", duration_sec: Number(params.CallDuration ?? 0) });
    else if (FINAL.includes(s) && !call.answered_at) await updateCall(call.id, { status: "they_missed" });
  }
  return new NextResponse(null, { status: 204 });
}
