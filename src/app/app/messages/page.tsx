import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { MemberChat } from "./chat";

export const metadata = { title: "Messages" };

/** The member's conversation with the gym: in-app messages plus texts and emails the gym sent them. */
export default async function MemberMessages() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("member_messages", { p_limit: 150 });
  const msgs = ((data ?? []) as { id: string; kind: string; direction: string; subject: string | null; body: string; created_at: string }[]).reverse();
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Messages</h1>
        <p className="text-sm text-muted">Chat with the {ctx.gymName} team. We usually reply within a few hours.</p>
      </div>
      <MemberChat initial={msgs} tz={ctx.settings.contact.timezone || "America/Los_Angeles"} linked={!!ctx.personId} />
    </div>
  );
}
