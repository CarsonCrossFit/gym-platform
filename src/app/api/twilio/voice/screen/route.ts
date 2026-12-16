import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { e164 } from "@/lib/sms";
import { gymVoice, voiceForm, updateCall, whoSpoken, twiml, say, hook } from "@/lib/calls";

// Played to a staff phone that picks up an incoming call: press 1 to take it. A personal voicemail
// that answers never presses 1, so the caller keeps ringing the others and then gets the gym's voicemail.
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  if (new URL(req.url).searchParams.get("ok") === "1") {
    if (!params.Digits) return twiml("<Hangup/>");
    const phone = e164(params.To);
    const { data: who } = await supabaseAdmin().from("call_phones").select("user_id, phone").eq("gym_id", call.gym_id);
    const staff = (who ?? []).find((w) => e164(w.phone) === phone);
    await updateCall(call.id, { status: "answered", answered_at: new Date().toISOString(), staff_phone: phone, staff_user_id: staff?.user_id ?? null });
    return twiml("");   // nothing more: Twilio connects the caller
  }
  const v = await gymVoice(call.gym_id);
  return twiml(`<Gather numDigits="1" timeout="8" action="${hook("screen", { c: call.id, ok: "1" }, true)}">${say(`Call for ${v.gymName} from ${await whoSpoken(call)}. Press 1 to answer.`)}</Gather><Hangup/>`);
}
