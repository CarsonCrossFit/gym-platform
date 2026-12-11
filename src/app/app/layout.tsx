import { GymHint } from "@/components/gym-hint";
import { requireContext } from "@/lib/context";
import { iconUrl } from "@/lib/app-icon";
import { MobileShell, type Tab } from "@/components/mobile-shell";
import { ThemeStyle } from "@/components/theme";
import Link from "next/link";
import { cookies } from "next/headers";
import { MessageCircle } from "lucide-react";
import { MEMBER_CHOICES, MEMBER_DEFAULT, MEMBER_FIXED_FIRST, MEMBER_FIXED_LAST, MEMBER_MAX, THEME_COOKIE, pickTabs, themeOf } from "@/lib/app-tabs";

// the installed app gets this gym's name and icon
export async function generateMetadata() {
  const ctx = await requireContext();
  const b = ctx.settings.brand;
  return {
    title: "Member app",
    manifest: `/api/app-manifest?g=${ctx.gymId}`,
    icons: { icon: iconUrl(ctx.gymId, b, 192), apple: iconUrl(ctx.gymId, b, 180) },
    appleWebApp: { capable: true, statusBarStyle: "default" as const, title: b.short_name || ctx.gymName },
  };
}

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  // the member picks the middle tabs (Me > Display); Home and Me always stay
  const jar = await cookies();
  const choices = MEMBER_CHOICES.filter((c) => c.key !== "store" || ctx.settings.rules.store_app_enabled !== false);
  const picked = pickTabs(jar.get("ui_tabs_app")?.value, choices, MEMBER_DEFAULT, MEMBER_MAX);
  const tabs: Tab[] = [MEMBER_FIXED_FIRST, ...picked.map((k) => choices.find((c) => c.key === k)!), MEMBER_FIXED_LAST]
    .map((t) => ({ href: t.href, label: t.label, icon: t.icon }));
  return (
    <>
      <ThemeStyle accent={ctx.settings.brand.accent_color} />
      <GymHint id={ctx.gymId} />
      <MobileShell gymName={ctx.gymName} logo={ctx.settings.brand.logo_url} tabs={tabs} theme={themeOf(jar.get(THEME_COOKIE)?.value)}
        right={<div className="flex items-center gap-1">
          {ctx.role !== "member" && <Link href={ctx.role === "coach" ? "/coach" : "/admin"} className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted">Staff view</Link>}
          <Link href="/app/messages" aria-label="Messages" className="grid h-11 w-11 place-items-center rounded-lg text-ink hover:bg-black/5"><MessageCircle size={22} aria-hidden /></Link>
        </div>}>
        {children}
      </MobileShell>
    </>
  );
}
