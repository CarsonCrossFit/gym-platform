import { GymHint } from "@/components/gym-hint";
import { requireContext, DESK } from "@/lib/context";
import { AdminShell } from "@/components/admin-shell";
import { AccountBanner } from "@/components/account-banner";
import { ThemeStyle } from "@/components/theme";
import { supabaseServer } from "@/lib/supabase/server";
import { SECTION_FEATURE, has } from "@/lib/plan";
import { localDate, zonedTime, addDays } from "@/lib/time";

import { gymAppMeta } from "@/lib/app-meta";
import { CallsProvider } from "@/components/call-button";
import { callRules } from "@/lib/call-rules";

export const generateMetadata = () => gymAppMeta(undefined, "admin", DESK);

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const endToday = zonedTime(addDays(localDate(new Date(), tz), 1), "00:00", tz).toISOString();
  const [{ data: me }, { data: pub }, tasks, unread, failed] = await Promise.all([
    ctx.personId ? supabase.from("people").select("first_name, last_name").eq("id", ctx.personId).single() : Promise.resolve({ data: null }),
    supabase.rpc("platform_public"),
    // the bell in the top bar: tasks due today (mine or nobody's), unread conversations, failed payments
    supabase.from("activities").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("kind", "task").is("done_at", null)
      .lt("due_at", endToday).or(`assigned_to.eq.${ctx.userId},assigned_to.is.null`),
    supabase.from("conversations").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).gt("unread", 0),
    supabase.from("memberships").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).eq("status", "past_due"),
  ]);
  const locked = Object.entries(SECTION_FEATURE).filter(([, f]) => !has(ctx.account, f)).map(([href]) => href);
  const notice = (pub as { banner?: string | null } | null)?.banner ?? null;
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <GymHint id={ctx.gymId} />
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
        alerts={{ tasks: tasks.count ?? 0, unread: unread.count ?? 0, failed: failed.count ?? 0 }}
      >
        <CallsProvider on={callRules(ctx.settings.rules).on && has(ctx.account, "calls")}>{children}</CallsProvider>
      </AdminShell>
    </>
  );
}
