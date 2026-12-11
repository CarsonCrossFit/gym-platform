import type { Brand } from "@/lib/types";

/** A short fingerprint of what the icon is made from, so phones fetch a new icon when the gym changes it. */
export function iconVersion(brand: Brand) {
  const s = `${brand.icon_url ?? ""}|${brand.icon_bg ?? ""}|${brand.logo_url ?? ""}|${brand.accent_color ?? ""}|${brand.name ?? ""}`;
  let h = 0;
  for (let i = 0; i < s.length; i += Math.max(1, Math.floor(s.length / 4000))) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
export const iconUrl = (gymId: string, brand: Brand, size: number) => `/app-icon/${size}?g=${gymId}&v=${iconVersion(brand)}`;
