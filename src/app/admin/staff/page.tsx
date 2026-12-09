import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, PageHeader, Avatar, Badge } from "@/components/ui";
import { ROLE_LABEL, type Role } from "@/lib/types";
import { fmtDate } from "@/lib/utils";
import { InviteForm, RoleControls } from "./staff-client";
export const metadata = { title: "Staff" };

export default async function StaffPage() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: team } = await supabase.from("gym_users").select("id, user_id, role, email, invited_at, people(id, first_name, last_name, photo_url)").eq("gym_id", ctx.gymId).neq("role", "member").order("role");
  const { count: members } = await supabase.from("gym_users").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("role", "member");
  return (
    <>
      <PageHeader title="Staff" subtitle="Who can sign in, and what each person can see. Hours, pay and certifications arrive in Phase 6." />
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader title="Team" subtitle={`${team?.length ?? 0} staff logins · ${members ?? 0} members with the app`} />
          <ul className="divide-y divide-line">
            {(team ?? []).map((t) => {
              const p = t.people as unknown as { id: string; first_name: string; last_name: string; photo_url: string | null } | null;
              const name = p ? `${p.first_name} ${p.last_name}`.trim() : t.email;
              return (
                <li key={t.id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                  <Avatar name={name ?? "?"} src={p?.photo_url} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium">{name}{t.user_id === ctx.userId && <span className="text-muted font-normal"> (you)</span>}</p>
                    <p className="text-xs text-muted">{t.email} · added {fmtDate(t.invited_at)}</p>
                  </div>
                  {t.role === "owner" || t.user_id === ctx.userId ? <Badge tone="brand">{ROLE_LABEL[t.role as Role]}</Badge> : <RoleControls id={t.id} role={t.role as Role} canOwner={ctx.role === "owner"} />}
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="space-y-6">
          <InviteForm canOwner={ctx.role === "owner"} />
          <Card className="p-5 text-sm space-y-2">
            <p className="font-semibold">What each role can do</p>
            <p><span className="font-medium">Manager:</span> everything except owner settings, deleting data and seeing other staff pay.</p>
            <p><span className="font-medium">Front desk / Sales:</span> people, leads, check-in, selling. Sees if a member is past due, never revenue.</p>
            <p><span className="font-medium">Coach:</span> coach app, rosters, notes. Never sees dollar amounts.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
