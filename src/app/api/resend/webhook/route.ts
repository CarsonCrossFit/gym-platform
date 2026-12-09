import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { svixValid } from "@/lib/comms-text";

// Resend webhook: delivered / opened / clicked / bounced / complained for each email we send.
export async function POST(req: Request) {
  const body = await req.text();
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new NextResponse("Webhook secret not set", { status: 503 });
  if (!svixValid(secret, req.headers.get("svix-id"), req.headers.get("svix-timestamp"), req.headers.get("svix-signature"), body)) {
    return new NextResponse("Bad signature", { status: 403 });
  }
  const e = JSON.parse(body) as { type?: string; data?: { email_id?: string; bounce?: { message?: string } } };
  const map: Record<string, string> = { "email.delivered": "delivered", "email.opened": "opened", "email.clicked": "clicked", "email.bounced": "bounced", "email.complained": "complained" };
  const ev = map[e.type ?? ""];
  if (ev && e.data?.email_id) {
    await supabaseAdmin().rpc("message_status", { p_provider_id: e.data.email_id, p_event: ev, p_error: e.data.bounce?.message ?? null });
  }
  return NextResponse.json({ ok: true });
}
