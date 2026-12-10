import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "./supabase/server";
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

/** Who is signed in, which gym they are working in, and their role there. Cached per request. */
export const getContext = cache(async (): Promise<GymContext | null> => {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [{ data: rows }, { data: isAdmin }] = await Promise.all([
    supabase.from("gym_users").select("gym_id, role, person_id, gyms(name, slug)").eq("user_id", user.id),
    supabase.rpc("is_platform_admin"),
  ]);
  const platformAdmin = isAdmin === true;
  const jar = await cookies();
  const gyms = (rows ?? []).map((r) => ({ id: r.gym_id, name: (r.gyms as unknown as { name: string }).name, role: r.role as Role }));

  // Support visit: a platform admin opens another gym (only while its owner allows it; the database checks the grant).
  const supportGym = platformAdmin ? jar.get("support_gym")?.value : undefined;
  if (supportGym && !gyms.some((g) => g.id === supportGym)) {
    const { data: g } = await supabase.from("gyms").select("id, name, slug").eq("id", supportGym).maybeSingle();
    if (g) {
      const [{ data: settings }, { data: acc }] = await Promise.all([
        supabase.from("gym_settings").select("*").eq("gym_id", g.id).single(),
        supabase.rpc("gym_features", { p_gym: g.id }),
      ]);
      return {
        userId: user.id, email: user.email ?? null, gymId: g.id, gymName: settings?.brand?.name || g.name, gymSlug: g.slug,
        role: "owner", personId: null, settings: settings as Settings, gyms, account: (acc as Account) ?? FULL_ACCOUNT, platformAdmin, support: true,
      };
    }
  }

  if (!rows?.length) return null;
  const wanted = jar.get("gym_id")?.value;
  const row = rows.find((r) => r.gym_id === wanted) ?? rows[0];
  const [{ data: settings }, { data: acc }] = await Promise.all([
    supabase.from("gym_settings").select("*").eq("gym_id", row.gym_id).single(),
    supabase.rpc("gym_features", { p_gym: row.gym_id }),
  ]);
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
