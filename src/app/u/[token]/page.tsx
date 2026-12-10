import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { Card } from "@/components/ui";
import { UnsubButtons } from "./buttons";
export const metadata = { title: "Email preferences" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("people").select("first_name, email, email_unsubscribed_at, gym_id").eq("unsub_token", token).maybeSingle();
  if (!p) notFound();
  const { data: g } = await admin.from("gym_settings").select("brand").eq("gym_id", p.gym_id).single();
  const { data: gym } = await admin.from("gyms").select("name").eq("id", p.gym_id).single();
  const name = (g?.brand as { name?: string })?.name || gym?.name || "the gym";
  return (
    <div className="min-h-dvh bg-bg grid place-items-center p-4">
      <Card className="max-w-md w-full p-6 space-y-4 text-center">
        <h1 className="text-2xl font-semibold">Email from {name}</h1>
        <p className="text-sm text-muted">Hi {p.first_name}. This controls news and offers sent to <span className="font-medium text-ink [overflow-wrap:anywhere]">{p.email}</span>. You&apos;ll still get receipts and booking emails.</p>
        <UnsubButtons token={token} unsubscribed={!!p.email_unsubscribed_at} gymName={name} />
      </Card>
    </div>
  );
}
