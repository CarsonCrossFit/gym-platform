import { NextResponse } from "next/server";
import { e164 } from "@/lib/sms";
import { gymVoice, voiceForm, updateCall, whoSpoken, recordAttrs, twiml, say, hook } from "@/lib/calls";

// Click to call, step 2: the staff member picked up. Press 1 (so a voicemail picking up never calls the member),
// then Twilio calls the member from the gym number and joins the two.
export async function POST(req: Request) {
  const { params, ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  const who = await whoSpoken(call);
  if (new URL(req.url).searchParams.get("go") !== "1") {
    if (["calling_you", "ringing_you"].includes(call.status)) await updateCall(call.id, { status: "you_answered" });
    return twiml(`<Gather numDigits="1" timeout="10" action="${hook("bridge", { c: call.id, go: "1" }, true)}">${say(`Press 1 to call ${who}.`)}</Gather>${say("No key pressed. Goodbye.")}<Hangup/>`);
  }
  if (!params.Digits) return twiml(`${say("Goodbye.")}<Hangup/>`);
  const v = await gymVoice(call.gym_id);
  const to = e164(call.to_number);
  if (!to || !v.number) return twiml(`${say("Sorry, that number can't be called.")}<Hangup/>`);
  await updateCall(call.id, { status: "ringing_them" });
  const whisper = v.rules.record ? ` url="${hook("whisper", { c: call.id }, true)}"` : "";
  return twiml(`${say(`Calling ${who}.`)}<Dial callerId="${v.number}" timeout="30" action="${hook("bridge-done", { c: call.id }, true)}"${recordAttrs(call.id, v)}>`
    + `<Number statusCallbackEvent="answered completed" statusCallback="${hook("status", { c: call.id, leg: "them" }, true)}" statusCallbackMethod="POST"${whisper}>${to}</Number></Dial><Hangup/>`);
}
