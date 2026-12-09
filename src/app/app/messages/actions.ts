"use server";
import { after } from "next/server";
import { requireContext } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";

export async function memberSend(body: string) {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("member_send", { p_body: body });
  if (error) return { error: "Couldn't send. Try again." };
  const r = data as { ok?: boolean; message?: string; person_id?: string };
  if (!r.ok) return { error: r.message ?? "Couldn't send." };
  after(async () => {
    // tell whoever owns the conversation (or the owner) that a member wrote in
    const admin = supabaseAdmin();
    const { data: c } = await admin.from("conversations").select("assigned_to").eq("person_id", r.person_id!).maybeSingle();
    let to = c?.assigned_to as string | null;
    if (!to) to = (await admin.from("gym_users").select("user_id").eq("gym_id", ctx.gymId).eq("role", "owner").order("created_at").limit(1).maybeSingle()).data?.user_id ?? null;
    const { data: p } = await admin.from("people").select("first_name, last_name").eq("id", r.person_id!).single();
    if (to) await sendPush(to, { title: `Message from ${p?.first_name ?? "a member"} ${p?.last_name ?? ""}`.trim(), body: body.slice(0, 140), url: `/admin/messages?c=${r.person_id}` });
  });
  return { ok: true };
}
