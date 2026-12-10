import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";
import { twilioForm, EMPTY_TWIML } from "../shared";

// Twilio "A message comes in" webhook for the gym's number. Saves the text to the
// person's conversation, records STOP / START, and alerts staff. Twilio itself sends
// the standard STOP / START / HELP replies.
export async function POST(req: Request) {
  const { params, ok, gymId } = await twilioForm(req);
  if (!ok) return new NextResponse("Bad signature", { status: 403 });
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("receive_sms", { p_to: params.To ?? "", p_from: params.From ?? "", p_body: params.Body ?? "", p_sid: params.MessageSid ?? null, p_gym: gymId });
  if (error) return new NextResponse(error.message, { status: 500 });
  const r = data as { ok: boolean; gym_id?: string; person_id?: string; action?: string; duplicate?: boolean };
  if (r.ok && !r.duplicate && r.person_id && r.gym_id) {
    after(async () => {
      const { data: c } = await admin.from("conversations").select("assigned_to").eq("person_id", r.person_id!).maybeSingle();
      const { data: p } = await admin.from("people").select("first_name, last_name").eq("id", r.person_id!).single();
      let to = c?.assigned_to as string | null;
      if (!to) to = (await admin.from("gym_users").select("user_id").eq("gym_id", r.gym_id!).eq("role", "owner").order("created_at").limit(1).maybeSingle()).data?.user_id ?? null;
      const name = `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim();
      const title = r.action === "opt_out" ? `${name} replied STOP` : `Text from ${name}`;
      if (to) await sendPush(to, { title, body: (params.Body ?? "").slice(0, 140), url: `/admin/messages?c=${r.person_id}` });
    });
  }
  return new NextResponse(EMPTY_TWIML, { headers: { "Content-Type": "text/xml" } });
}
