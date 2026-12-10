import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { SettingsForm, type PlatformSettings } from "../forms";

export const dynamic = "force-dynamic";

export default async function PlatformSettingsPage() {
  const supabase = await supabaseServer();
  const { data: ok } = await supabase.rpc("is_platform_admin");
  if (ok !== true) return null;
  const admin = supabaseAdmin();   // platform_settings / platform_admins have no browser access at all
  const [{ data: s }, { data: plans }, { data: admins }] = await Promise.all([
    admin.from("platform_settings").select("*").eq("id", true).single(),
    admin.from("platform_plans").select("key, name").order("sort"),
    admin.from("platform_admins").select("email, added_at").order("added_at"),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Sign-ups, free trials and notices for every gym on the platform." />
      <Card><div className="p-5"><SettingsForm s={s as PlatformSettings} plans={plans ?? []} /></div></Card>
      <Card>
        <CardHeader title="Platform team" subtitle="People who can open this console. Ask Claude to add someone." />
        <ul className="divide-y divide-line text-sm">
          {(admins ?? []).map((a) => <li key={a.email ?? a.added_at} className="px-5 py-3 flex justify-between"><span>{a.email}</span><span className="text-muted">since {fmtDate(a.added_at)}</span></li>)}
        </ul>
      </Card>
    </div>
  );
}
