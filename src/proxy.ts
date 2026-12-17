import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Keeps the Supabase sign-in session fresh on every request.
export async function proxy(request: NextRequest) {
  // A support visit is look-only: no API call that changes anything (server actions are stopped in requireContext).
  if (request.cookies.get("support_gym") && request.nextUrl.pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    return NextResponse.json({ error: "Support mode is read-only." }, { status: 403 });
  }
  // pages read this to send people back where they were after the two-step code
  request.headers.set("x-path", request.nextUrl.pathname + request.nextUrl.search);
  // A gym's own web address (carson.<APP_DOMAIN> or its custom domain): pages know which gym, and "/" is the gym's home page.
  request.headers.delete("x-gym-slug");
  const slug = await gymForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  let target: string | null = null;
  if (slug) {
    request.headers.set("x-gym-slug", slug);
    const short: Record<string, string> = { "/": `/g/${slug}`, "/pricing": `/g/${slug}/pricing`, "/programs": `/g/${slug}/programs`, "/intro": `/intro/${slug}`, "/join": `/join/${slug}` };
    target = short[request.nextUrl.pathname] ?? null;
  }
  const pass = () => (target ? NextResponse.rewrite(new URL(target + request.nextUrl.search, request.url), { request }) : NextResponse.next({ request }));
  let response = pass();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = pass();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  // refreshes an expiring session; the token is checked against the project's public signing key here, without a trip to Supabase
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};

// ---------- which gym a web address belongs to ----------
const SUBDOMAIN_SKIP = new Set(["www", "app", "api", "admin", "mail", "help", "support", "status", "docs", "blog", "start", "platform"]);
const hostCache = new Map<string, { slug: string | null; at: number }>();

async function gymForHost(raw: string | null): Promise<string | null> {
  if (!raw) return null;
  const host = raw.split(",")[0].trim().toLowerCase().split(":")[0];
  const app = (process.env.APP_DOMAIN ?? "").trim().toLowerCase().replace(/^\*\./, "");
  if (app && host.endsWith(`.${app}`)) {
    const sub = host.slice(0, -app.length - 1);
    return !sub.includes(".") && !SUBDOMAIN_SKIP.has(sub) && /^[a-z0-9-]+$/.test(sub) ? sub : null;
  }
  // the app's own addresses are never a gym's custom domain
  const own = [app, `www.${app}`, "localhost", "127.0.0.1", ...(process.env.PRODUCT_HOSTS ?? "").split(","), hostOf(process.env.NEXT_PUBLIC_SITE_URL), process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]
    .map((h) => (h ?? "").trim().toLowerCase()).filter(Boolean);
  if (own.includes(host) || host.endsWith(".vercel.app") || !host.includes(".")) return null;
  const hit = hostCache.get(host);
  if (hit && Date.now() - hit.at < (hit.slug ? 300_000 : 60_000)) return hit.slug;
  let slug: string | null = null;
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/gym_by_host`, {
      method: "POST", cache: "no-store",
      // apikey only: the newer publishable keys are not tokens, so they must not go in Authorization
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ p_host: host }),
    });
    slug = r.ok ? ((await r.json()) as string | null) : null;
  } catch { slug = hit?.slug ?? null; }
  if (hostCache.size > 2000) hostCache.clear();
  hostCache.set(host, { slug, at: Date.now() });
  return slug;
}
function hostOf(url?: string) {
  try { return url ? new URL(url).hostname : ""; } catch { return ""; }
}
