import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { iconUrl } from "@/lib/app-icon";
import type { Brand } from "@/lib/types";

// The installable app's details for one gym: its name and its own icon. /api/app-manifest?g=<gym id>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const g = sp.get("g") ?? "";
  // installed from the coach or admin view: open there (sign-in still decides what they can see)
  const start = ({ coach: "/coach", admin: "/admin" } as Record<string, string>)[sp.get("start") ?? ""] ?? "/app";
  let brand: Brand = {};
  if (UUID.test(g)) brand = ((await supabaseAdmin().from("gym_settings").select("brand").eq("gym_id", g).maybeSingle()).data?.brand ?? {}) as Brand;
  const name = brand.name || process.env.NEXT_PUBLIC_APP_NAME || "Gym app";
  const icons = UUID.test(g)
    ? [{ src: iconUrl(g, brand, 192), sizes: "192x192", type: "image/png" }, { src: iconUrl(g, brand, 512), sizes: "512x512", type: "image/png" }, { src: iconUrl(g, brand, 512) + (brand.icon_made ? "" : "&mask=1"), sizes: "512x512", type: "image/png", purpose: "maskable" }]
    : [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }];
  return NextResponse.json({
    name, short_name: brand.short_name || name, id: start, start_url: start, scope: "/", display: "standalone",
    background_color: /^#[0-9a-f]{6}$/i.test(brand.icon_bg ?? "") ? brand.icon_bg : "#f6f6f7", theme_color: "#111114", icons,
  }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
