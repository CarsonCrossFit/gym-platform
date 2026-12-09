import { requireContext, DESK } from "@/lib/context";
import { AdminShell } from "@/components/admin-shell";
import { ThemeStyle } from "@/components/theme";
import { supabaseServer } from "@/lib/supabase/server";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: me } = ctx.personId
    ? await supabase.from("people").select("first_name, last_name").eq("id", ctx.personId).single()
    : { data: null };
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <AdminShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} role={ctx.role} userName={me ? `${me.first_name} ${me.last_name}`.trim() : ctx.email ?? ""}>
        {children}
      </AdminShell>
    </>
  );
}
