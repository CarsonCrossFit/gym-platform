import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { twilioForm } from "../shared";

// Twilio delivery receipts (StatusCallback on each text we send).
export async function POST(req: Request) {
  const { params, ok, gymId } = await twilioForm(req);
  if (!ok) return new NextResponse("Bad signature", { status: 403 });
  const status = params.MessageStatus ?? params.SmsStatus;
  if (params.MessageSid && ["delivered", "failed", "undelivered"].includes(status ?? "")) {
    await supabaseAdmin().rpc("message_status", { p_provider_id: params.MessageSid, p_event: status, p_error: params.ErrorCode ? `Carrier error ${params.ErrorCode}` : null, p_gym: gymId });
  }
  return new NextResponse(null, { status: 204 });
}
