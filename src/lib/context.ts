import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "./supabase/server";
import type { Role, Settings } from "./types";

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
};

/** Who is signed in, which gym they are working in, and their role there. Cached per request. */
export const getContext = cache(async (): Promise<GymContext | null> => {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: rows } = await supabase
    .from("gym_users")
    .select("gym_id, role, person_id, gyms(name, slug)")
    .eq("user_id", user.id);
  if (!rows?.length) return null;
  const jar = await cookies();
  const wanted = jar.get("gym_id")?.value;
  const row = rows.find((r) => r.gym_id === wanted) ?? rows[0];
  const { data: settings } = await supabase.from("gym_settings").select("*").eq("gym_id", row.gym_id).single();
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
    gyms: rows.map((r) => ({ id: r.gym_id, name: (r.gyms as unknown as { name: string }).name, role: r.role as Role })),
  };
});

export async function requireContext(allowed?: Role[]) {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  if (allowed && !allowed.includes(ctx.role)) redirect(homeFor(ctx.role));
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
