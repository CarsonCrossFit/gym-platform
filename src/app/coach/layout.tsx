import { GymHint } from "@/components/gym-hint";
import { requireContext, STAFF } from "@/lib/context";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "@/components/link";
import { cookies } from "next/headers";
import { Settings, Smartphone } from "lucide-react";
import { COACH_CHOICES, COACH_DEFAULT, COACH_FIXED_FIRST, COACH_MAX, THEME_COOKIE, pickTabs, themeOf } from "@/lib/app-tabs";

import { gymAppMeta, appViewport } from "@/lib/app-meta";
import { CallsProvider } from "@/components/call-button";
import { callRules } from "@/lib/call-rules";
import { has } from "@/lib/plan";

// installing from the coach view gets the gym's icon and opens on the coach view
export const generateMetadata = () => gymAppMeta("Coach", "coach", STAFF);
export const generateViewport = appViewport;

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext(STAFF);
  const lift = ctx.settings.contact.lift_check_url;
  // coaches pick their tabs in Settings (gear, top right); Today always stays first
  const jar = await cookies();
  const choices = COACH_CHOICES.filter((c) => c.key !== "liftcheck" || lift).map((c) => (c.key === "liftcheck" ? { ...c, href: lift! } : c));
  const picked = pickTabs(jar.get("ui_tabs_coach")?.value, choices, COACH_DEFAULT, COACH_MAX);
  const tabs: Tab[] = [COACH_FIXED_FIRST, ...picked.map((k) => choices.find((c) => c.key === k)!)]
    .map((t) => ({ href: t.href, label: t.label, icon: t.icon, external: t.external }));
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <GymHint id={ctx.gymId} />
      <MobileShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} tabs={tabs} theme={themeOf(jar.get(THEME_COOKIE)?.value)} width="coach"
        right={<span className="flex items-center gap-1"><Link href="/coach/help" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Help</Link><Link href="/app" aria-label="Switch to the member app" title="Member app" data-testid="to-member-app" className="grid h-11 w-11 place-items-center rounded-lg text-ink hover:bg-black/5"><Smartphone size={21} aria-hidden /></Link><Link href="/coach/settings" aria-label="Settings" className="grid h-11 w-11 place-items-center rounded-lg text-ink hover:bg-black/5"><Settings size={21} aria-hidden /></Link>{ctx.role !== "coach" && <Link href="/admin" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Admin</Link>}</span>}>
        <CallsProvider on={callRules(ctx.settings.rules).on && has(ctx.account, "calls")}>{children}</CallsProvider>
      </MobileShell>
    </>
  );
}
