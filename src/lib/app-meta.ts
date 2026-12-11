import { requireContext } from "@/lib/context";
import type { Role } from "@/lib/types";
import { iconUrl } from "@/lib/app-icon";

/** Page metadata that makes "Install" / "Add to Home Screen" use this gym's own name, icon and colors. */
export async function gymAppMeta(title: string | undefined, start: "app" | "coach" | "admin", roles?: Role[]) {
  const ctx = await requireContext(roles);
  const b = ctx.settings.brand;
  return {
    ...(title ? { title } : {}),
    manifest: `/api/app-manifest?g=${ctx.gymId}${start === "app" ? "" : `&start=${start}`}`,
    icons: { icon: iconUrl(ctx.gymId, b, 192), apple: iconUrl(ctx.gymId, b, 180) },
    appleWebApp: { capable: true, statusBarStyle: "default" as const, title: b.short_name || ctx.gymName },
  };
}

/** The phone's top bar color follows the app's light/dark choice (server-side, so it survives moving between tabs). */
export async function appViewport() {
  const { cookies } = await import("next/headers");
  const { THEME_COOKIE, themeOf } = await import("@/lib/app-tabs");
  const t = themeOf((await cookies()).get(THEME_COOKIE)?.value);
  const LIGHT = "#ffffff", DARK = "#0b0b0c";
  return {
    themeColor: t === "dark" ? DARK : t === "light" ? LIGHT
      : [{ media: "(prefers-color-scheme: light)", color: LIGHT }, { media: "(prefers-color-scheme: dark)", color: DARK }],
  };
}
