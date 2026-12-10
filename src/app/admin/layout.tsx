import { requireContext, DESK } from "@/lib/context";
import { AdminShell } from "@/components/admin-shell";
import { AccountBanner } from "@/components/account-banner";
import { ThemeStyle } from "@/components/theme";
import { supabaseServer } from "@/lib/supabase/server";
import { SECTION_FEATURE, has } from "@/lib/plan";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const [{ data: me }, { data: pub }] = await Promise.all([
    ctx.personId ? supabase.from("people").select("first_name, last_name").eq("id", ctx.personId).single() : Promise.resolve({ data: null }),
    supabase.rpc("platform_public"),
  ]);
  const locked = Object.entries(SECTION_FEATURE).filter(([, f]) => !has(ctx.account, f)).map(([href]) => href);
  const notice = (pub as { banner?: string | null } | null)?.banner ?? null;
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <AdminShell
        gymName={ctx.gymName}
        logo={ctx.settings.brand.logo_url}
        role={ctx.role}
        userName={ctx.support ? `Support (${ctx.email ?? ""})` : me ? `${me.first_name} ${me.last_name}`.trim() : ctx.email ?? ""}
        locked={locked}
        platformAdmin={ctx.platformAdmin}
        gyms={ctx.support ? [] : ctx.gyms}
        gymId={ctx.gymId}
        banner={<AccountBanner ctx={ctx} notice={notice} />}
      >
        {children}
      </AdminShell>
    </>
  );
}
