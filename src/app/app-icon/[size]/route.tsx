import { ImageResponse } from "next/og";
import { supabaseAdmin } from "@/lib/supabase/server";
import { readableOn } from "@/lib/utils";
import type { Brand } from "@/lib/types";

/**
 * The gym's own phone app icon (home screen, install prompt, notifications), made on the fly:
 * the uploaded square app icon if there is one, else the logo on white, else the gym's initials on its color.
 * Public on purpose: it's what any phone shows. /app-icon/192?g=<gym id>
 */
const SIZES = [96, 180, 192, 512];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = SIZES.includes(Number((await params).size)) ? Number((await params).size) : 192;
  const sp = new URL(req.url).searchParams;
  const g = sp.get("g") ?? "";
  // Android crops "maskable" icons to a circle: keep an uploaded picture inside the safe middle 80%
  const mask = sp.get("mask") === "1";
  let brand: Brand = {};
  if (UUID.test(g)) {
    const { data } = await supabaseAdmin().from("gym_settings").select("brand").eq("gym_id", g).maybeSingle();
    brand = (data?.brand ?? {}) as Brand;
  }
  const accent = /^#[0-9a-f]{6}$/i.test(brand.accent_color ?? "") ? brand.accent_color! : "#111114";
  const usable = (u?: string | null) => !!u && /^data:image\/(png|jpeg|svg\+xml);base64,/.test(u);
  const initials = (brand.name ?? "Gym").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "G";
  const body = usable(brand.icon_url)
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={brand.icon_url!} width={size} height={size} style={{ width: size, height: size, objectFit: "cover" }} alt="" />
    : usable(brand.logo_url)
      ? <div style={{ width: size, height: size, background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logo_url!} style={{ maxWidth: size * 0.72, maxHeight: size * 0.72, objectFit: "contain" }} alt="" />
        </div>
      : <div style={{ width: size, height: size, background: accent, color: readableOn(accent), display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * (initials.length > 1 ? 0.4 : 0.5), fontWeight: 700, letterSpacing: -size * 0.01 }}>{initials}</div>;
  const pad = /^#[0-9a-f]{6}$/i.test(brand.icon_bg ?? "") ? brand.icon_bg! : "#ffffff";
  const art = mask && usable(brand.icon_url)
    ? <div style={{ width: size, height: size, background: pad, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={brand.icon_url!} width={Math.round(size * 0.8)} height={Math.round(size * 0.8)} style={{ objectFit: "cover" }} alt="" />
      </div>
    : body;
  try {
    return new ImageResponse(art, { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } });
  } catch {
    // a logo the image maker can't read: fall back to the initials
    return new ImageResponse(<div style={{ width: size, height: size, background: accent, color: readableOn(accent), display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.4, fontWeight: 700 }}>{initials}</div>, { width: size, height: size });
  }
}
