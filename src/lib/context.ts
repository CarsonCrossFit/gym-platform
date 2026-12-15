import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "./supabase/server";
import { cachedBrand } from "./brand-pictures";
import type { Role, Settings } from "./types";
import { type Account, FULL_ACCOUNT } from "./plan";

export type GymContext = {
  userId: string;
  email: string | null;
  gymId: string;
  gymName: string;
  gymSlug: string;
  role: Role;
  personId: string | null;
  settings: Settings;
  gyms: { id: string; name: string; role: Role }[];
  /** The gym's software plan and features (Phase 9). */
  account: Account;
  /** Runs the platform (owner console). */
  platformAdmin: boolean;
  /** A platform admin looking at someone else's gym, read-only, with the owner's permission. */
  support: boolean;
};

/** Every settings column except the brand (it carries the logo and app icon pictures). */
const SETTINGS_COLS = "gym_id, contact, hours, rules, programs, updated_at";
/** Adds the brand with small picture links, kept between requests until the settings change. */
async function withBrand(r: { data: unknown }): Promise<{ data: Settings | null }> {
  const s = r.data as (Omit<Settings, "brand"> & { updated_at?: string }) | null;
  if (!s?.gym_id) return { data: null };
  return { data: { ...s, brand: await cachedBrand(s.gym_id, s.updated_at ?? "") } };
}

/** Who is signed in, which gym they are working in, and their role there. Cached per request. */
export const getContext = cache(async (): Promise<GymContext | null> => {
  const supabase = await supabaseServer();
  // The signed-in person's token is checked on this server (no trip); the full user record (for two-step) is fetched
  // alongside their gyms instead of before them.
  const { data: cl } = await supabase.auth.getClaims();
  const uid = cl?.claims?.sub;
  if (!uid) return null;
  const path = (await headers()).get("x-path") ?? "/";
  const jar = await cookies();
  const wanted = jar.get("gym_id")?.value;
  // the gym this device used last (a hint only: it is checked against their gyms below)
  const hint = wanted ?? jar.get("gym_hint")?.value;
  const [{ data: { user } }, { data: rows }, { data: isAdmin }, early] = await Promise.all([
    supabase.auth.getUser(),
    // the gym's settings come along in the same trip (all but the brand, whose pictures are heavy: see withBrand)
    supabase.from("gym_users").select(`gym_id, role, person_id, gyms(name, slug, gym_settings(${SETTINGS_COLS}))`).eq("user_id", uid),
    supabase.rpc("is_platform_admin"),
    // that gym's features can come in the same trip too
    hint && /^[0-9a-f-]{36}$/.test(hint) ? supabase.rpc("gym_features", { p_gym: hint }) : Promise.resolve(null),
  ]);
  if (!user || user.id !== uid) return null;
  // Two-step sign-in: someone who turned it on must enter the code from their phone app before anything else.
  // (factors come from the fresh user record, so a reset by the owner takes effect straight away)
  const twoStepOn = (user.factors ?? []).some((f) => f.status === "verified");
  const aal = { currentLevel: cl?.claims?.aal };
  if (twoStepOn && aal?.currentLevel !== "aal2") redirect(`/login/verify?next=${encodeURIComponent(path)}`);
  const platformAdmin = isAdmin === true;
  const gyms = (rows ?? []).map((r) => ({ id: r.gym_id, name: (r.gyms as unknown as { name: string }).name, role: r.role as Role }));

  // Support visit: a platform admin opens another gym (only while its owner allows it; the database checks the grant).
  const supportGym = platformAdmin ? jar.get("support_gym")?.value : undefined;
  if (supportGym && !gyms.some((g) => g.id === supportGym)) {
    const { data: g } = await supabase.from("gyms").select("id, name, slug").eq("id", supportGym).maybeSingle();
    if (g) {
      const [{ data: settings }, { data: acc }] = await Promise.all([
        supabase.from("gym_settings").select(SETTINGS_COLS).eq("gym_id", g.id).single().then(withBrand),
        supabase.rpc("gym_features", { p_gym: g.id }),
      ]);
      return {
        userId: user.id, email: user.email ?? null, gymId: g.id, gymName: settings?.brand?.name || g.name, gymSlug: g.slug,
        role: "owner", personId: null, settings: settings as Settings, gyms, account: (acc as Account) ?? FULL_ACCOUNT, platformAdmin, support: true,
      };
    }
  }

  if (!rows?.length) return null;
  // on a gym's own web address, that gym comes first
  const hostSlug = (await headers()).get("x-gym-slug");
  const row = (hostSlug && rows.find((r) => (r.gyms as unknown as { slug: string }).slug === hostSlug)) || rows.find((r) => r.gym_id === wanted) || rows[0];
  const embedded = (row.gyms as unknown as { gym_settings: Settings | Settings[] | null }).gym_settings;
  const pre = Array.isArray(embedded) ? embedded[0] : embedded;
  const [{ data: settings }, { data: acc }] = await Promise.all([
    (pre ? Promise.resolve({ data: pre }) : supabase.from("gym_settings").select(SETTINGS_COLS).eq("gym_id", row.gym_id).single()).then(withBrand),
    early && row.gym_id === hint && !early.error ? Promise.resolve(early) : supabase.rpc("gym_features", { p_gym: row.gym_id }),
  ]);
  // The gym asks office staff to use two-step sign-in: until they set it up, the setup page is the only page they get.
  if ((settings as Settings | null)?.rules?.require_two_step === true && DESK.includes(row.role as Role) && !twoStepOn
    && !path.startsWith("/account/security")) redirect("/account/security?required=1");
  const gym = row.gyms as unknown as { name: string; slug: string };
  return {
    userId: user.id,
    email: user.email ?? null,
    gymId: row.gym_id,
    gymName: settings?.brand?.name || gym.name,
    gymSlug: gym.slug,
    role: row.role as Role,
    personId: row.person_id,
    settings: settings as Settings,
    gyms,
    account: (acc as Account) ?? FULL_ACCOUNT,
    platformAdmin,
    support: false,
  };
});

export const PAUSED_MESSAGE = "Your gym software account is paused, so changes are switched off. The owner can fix billing in Settings > Plan & billing.";

export async function requireContext(allowed?: Role[], o: { whilePaused?: boolean } = {}) {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  if (allowed && !allowed.includes(ctx.role)) redirect(homeFor(ctx.role));
  // Support visits are look-only: no server action (save, send, charge...) runs, whatever the screen.
  if (ctx.support && (await headers()).get("next-action")) throw new Error("Support mode is read-only.");
  // Unpaid software bill or a trial that ended: the office screens are look-only until billing is fixed.
  // Members and coaches carry on, so classes, bookings and member payments keep running.
  if (!o.whilePaused && ctx.account.read_only && DESK.includes(ctx.role) && (await headers()).get("next-action")) throw new Error(PAUSED_MESSAGE);
  return ctx;
}

export function homeFor(role: Role) {
  if (role === "member") return "/app";
  if (role === "coach") return "/coach";
  return "/admin";
}

export const STAFF: Role[] = ["owner", "manager", "front_desk", "coach"];
export const DESK: Role[] = ["owner", "manager", "front_desk"];
export const ADMIN: Role[] = ["owner", "manager"];
