import { NextResponse } from "next/server";
import { gymVoice, voiceForm, twiml, say } from "@/lib/calls";

// Settings > Phone calls > "Call my phone": proves the number, the keys and the webhooks all work.
export async function POST(req: Request) {
  const { ok, call } = await voiceForm(req);
  if (!ok || !call) return new NextResponse("Bad signature", { status: 403 });
  const v = await gymVoice(call.gym_id);
  return twiml(`${say(`This is a test call from ${v.gymName}. Phone calls are set up and working. Goodbye.`)}<Hangup/>`);
}
