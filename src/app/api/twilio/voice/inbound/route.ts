import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { gymVoice, ringTargets, recordAttrs, voicemailTwiml, twiml, say, hook } from "@/lib/calls";
import { twilioForm } from "../../shared";

// "A call comes in" on the gym number: ring the staff who take calls (each presses 1 to pick up), else voicemail.
export async function POST(req: Request) {
  const { params, ok, gymId } = await twilioForm(req);
  if (!ok) return new NextResponse("Bad signature", { status: 403 });
  if (!gymId) return twiml(`${say("Sorry, this number isn't set up for calls.")}<Hangup/>`);
  const v = await gymVoice(gymId);
  if (!v.rules.on) return twiml(`${say(`Sorry, ${v.gymName} can't take calls on this number right now. Please send a text instead.`)}<Hangup/>`);
  const admin = supabaseAdmin();
  // Twilio can ask twice for the same call: keep one row
  let { data: call } = await admin.from("calls").select("id").eq("call_sid", params.CallSid ?? "").maybeSingle();
  if (!call) {
    const { data: pid } = await admin.rpc("find_caller", { p_gym: gymId, p_phone: params.From ?? "", p_create: false });
    ({ data: call } = await admin.from("calls").insert({
      gym_id: gymId, person_id: (pid as string | null) ?? null, direction: "in", from_number: params.From ?? null, to_number: params.To ?? null,
      call_sid: params.CallSid ?? null, status: "ringing",
    }).select("id").single());
  }
  if (!call) return twiml(`${say("Sorry, something went wrong. Please try again.")}<Hangup/>`);
  const notice = v.rules.record ? say("This call may be recorded.") : "";
  const targets = await ringTargets(gymId, v.rules);
  if (!targets.length) return twiml(notice + voicemailTwiml(call.id, v));
  const numbers = targets.map((t) => `<Number url="${hook("screen", { c: call.id }, true)}">${t.phone}</Number>`).join("");
  return twiml(`${notice}<Dial timeout="${v.rules.ringSeconds}" answerOnBridge="true" action="${hook("inbound-done", { c: call.id }, true)}"${recordAttrs(call.id, v)}>${numbers}</Dial>`);
}
