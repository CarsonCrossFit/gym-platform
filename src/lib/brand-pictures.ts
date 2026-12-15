import "server-only";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "./supabase/server";
import type { Brand } from "./types";

/**
 * The gym's logo and app icon are stored as pictures inside the settings (hundreds of KB). Sending them with every
 * page made each screen heavier and pulled them out of the database on every request, so screens get the brand with
 * small picture links instead (/api/brand/<gym>/logo?v=...), and the pictures themselves are served and cached once.
 */
const picture = (v: unknown): v is string => typeof v === "string" && v.startsWith("data:");
const ver = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 12);

export function liteBrand(gymId: string, brand: Brand | null | undefined): Brand {
  const b: Brand = { ...(brand ?? {}) };
  if (picture(b.logo_url)) b.logo_url = `/api/brand/${gymId}/logo?v=${ver(b.logo_url)}`;
  if (picture(b.icon_url)) b.icon_url = `/api/brand/${gymId}/icon?v=${ver(b.icon_url)}`;
  return b;
}

/** The brand as stored, pictures included: for saving changes and for drawing pictures from it. */
export async function fullBrand(gymId: string): Promise<Brand> {
  const { data } = await supabaseAdmin().from("gym_settings").select("brand").eq("gym_id", gymId).maybeSingle();
  return (data?.brand ?? {}) as Brand;
}

/** The brand with picture links, kept between requests until the settings change (`version` = settings updated_at). */
export function cachedBrand(gymId: string, version: string): Promise<Brand> {
  return unstable_cache(async () => liteBrand(gymId, await fullBrand(gymId)), ["brand-lite", gymId, version], {
    revalidate: 3600,
    tags: [`brand:${gymId}`],
  })();
}

/** The picture behind a /api/brand link, or null. */
export function brandPicture(brand: Brand, kind: "logo" | "icon") {
  const v = kind === "logo" ? brand.logo_url : brand.icon_url;
  if (!picture(v)) return null;
  const m = /^data:([a-z0-9.+/-]+);base64,(.*)$/i.exec(v);
  if (!m) return null;
  return { type: m[1], bytes: Buffer.from(m[2], "base64"), version: ver(v) };
}
