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
