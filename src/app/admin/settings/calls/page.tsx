import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PlanGate } from "@/components/plan-gate";
import { Notice } from "@/components/ui";
import { gymVoice } from "@/lib/calls";
import { prettyPhone } from "@/lib/utils";
import { CallSettingsForm } from "./form";

export const metadata = { title: "Phone calls" };

const ROLE: Record<string, string> = { owner: "Owner", manager: "Manager", front_desk: "Front desk", coach: "Coach" };

export default async function CallsSettingsPage() {
  const ctx = await requireContext(ADMIN);
  const admin = supabaseAdmin();
  const [v, { data: users }, { data: phones }] = await Promise.all([
    gymVoice(ctx.gymId),
    admin.from("gym_users").select("user_id, role, email, people(first_name, last_name)").eq("gym_id", ctx.gymId).in("role", ["owner", "manager", "front_desk", "coach"]).order("created_at"),
    admin.from("call_phones").select("user_id, phone, ring_incoming").eq("gym_id", ctx.gymId),
  ]);
  const byUser = new Map((phones ?? []).map((p) => [p.user_id as string, p]));
  const staff = (users ?? []).map((u) => {
    const p = u.people as unknown as { first_name: string; last_name: string } | null;
    const ph = byUser.get(u.user_id as string);
    return {
      userId: u.user_id as string, role: ROLE[u.role as string] ?? String(u.role), me: u.user_id === ctx.userId,
      name: p ? `${p.first_name} ${p.last_name ?? ""}`.trim() : (u.email as string) ?? "Staff",
      phone: ph?.phone ? prettyPhone(ph.phone) : "", ring: !!ph?.ring_incoming,
    };
  });
  const connected = !!v.creds && !!v.number;
  return (
    <PlanGate feature="calls">
      <div className="space-y-4">
        {!connected && (
          <Notice tone="yellow" title="Connect Twilio first"
            action={<Link href="/admin/settings/connections" className="text-sm font-medium underline">Stripe, texting &amp; email</Link>}>
            Calls use the same Twilio account and number as your texts. Once texting is connected, come back here to turn calls on.
          </Notice>
        )}
        <CallSettingsForm rules={ctx.settings.rules as Record<string, unknown>} staff={staff} number={v.number ? prettyPhone(v.number) : null} connected={connected} gymName={ctx.gymName} />
      </div>
    </PlanGate>
  );
}
