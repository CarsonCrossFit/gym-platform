"use server";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { slugify, uniqueSlug, RESERVED_SLUGS, TIME_ZONES, suggestPlan } from "@/lib/signup";

type R = { error?: string; ok?: string; url?: string } | null;

/** A new gym starts its free trial (or the platform owner adds a gym for a customer). */
export async function startGym(_: R, fd: FormData): Promise<R> {
  const admin = supabaseAdmin();
  const supabase = await supabaseServer();
  const { data: { user: me } } = await supabase.auth.getUser();
  const { data: isAdmin } = me ? await supabase.rpc("is_platform_admin") : { data: false };
  const byAdmin = isAdmin === true;

  const [{ data: pub }, { count: gymCount }] = await Promise.all([
    admin.rpc("platform_public"),
    admin.from("gyms").select("id", { count: "exact", head: true }),
  ]);
  if (!gymCount) return { error: "This install has no gyms yet. Use the first-time setup page instead.", url: "/setup" };
  if (!byAdmin && !(pub as { signups_open?: boolean } | null)?.signups_open) return { error: "Sign-ups aren't open yet." };

  // bots: a hidden field people never fill, and at most 5 tries an hour from one address
  if (String(fd.get("company_website") || "")) return { error: "Something went wrong. Please try again." };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "local").split(",")[0].trim();
  const ipHash = createHash("sha256").update(`${process.env.SUPABASE_SERVICE_ROLE_KEY?.slice(-16) ?? "gym"}:${ip}`).digest("hex").slice(0, 32);
  let attempt: number | null = null;
  if (!byAdmin) {
    const { count } = await admin.from("signup_attempts").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("at", new Date(Date.now() - 3_600_000).toISOString());
    if ((count ?? 0) >= 5) return { error: "Too many tries. Please wait an hour or contact support." };
    const { data: att } = await admin.from("signup_attempts").insert({ ip_hash: ipHash }).select("id").single();
    attempt = att?.id ?? null;
  }

  const gymName = String(fd.get("gym_name") || "").trim().slice(0, 80);
  const first = String(fd.get("first_name") || "").trim().slice(0, 60);
  const last = String(fd.get("last_name") || "").trim().slice(0, 60);
  const email = String(fd.get("email") || "").trim().toLowerCase();
  const password = String(fd.get("password") || "");
  const tz = String(fd.get("timezone") || "America/Los_Angeles");
  const city = String(fd.get("city") || "").trim().slice(0, 80);
  const state = String(fd.get("state") || "").trim().slice(0, 40);
  const members = Math.max(0, Number(fd.get("members") || 0) || 0);
  if (!gymName || !first || !email) return { error: "Please fill in the gym name, your name and your email." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "That email doesn't look right." };
  if (!byAdmin && password.length < 8) return { error: "Use a password with at least 8 characters." };
  if (!TIME_ZONES.some((z) => z.value === tz)) return { error: "Pick your time zone." };
  if (!byAdmin && fd.get("terms") !== "on") return { error: "Please agree to the terms to continue." };

  // web address: gym name, made unique
  const base = slugify(gymName);
  const { data: similar } = await admin.from("gyms").select("slug").like("slug", `${base.slice(0, 36)}%`);
  const taken = new Set([...(similar ?? []).map((g) => g.slug), ...RESERVED_SLUGS]);
  const slug = uniqueSlug(RESERVED_SLUGS.has(base) ? `${base}-gym` : base, taken);

  const { data: created, error: uErr } = await admin.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { first_name: first, last_name: last },
    ...(password ? { password } : {}),
  });
  if (uErr || !created.user) {
    const exists = /already|registered|exists/i.test(uErr?.message ?? "");
    return { error: exists ? "There's already an account with that email. Sign in instead, or use another email." : (uErr?.message ?? "Could not create your account.") };
  }
  const { data: gymId, error: gErr } = await admin.rpc("create_gym", {
    p_slug: slug, p_name: gymName, p_owner: created.user.id, p_owner_email: email, p_first: first, p_last: last,
    p_timezone: tz, p_city: city || null, p_state: state || null, p_plan: members ? suggestPlan(members) : null, p_source: byAdmin ? "added_by_platform" : "signup",
  });
  if (gErr || !gymId) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: gErr?.message ?? "Could not create the gym." };
  }
  if (fd.get("sample") === "on") {
    for (const fn of ["seed_sample_data", "seed_sample_billing", "seed_sample_schedule", "seed_sample_leads", "seed_sample_comms", "seed_sample_staff", "seed_sample_phase7"]) {
      await admin.rpc(fn, { p_gym: gymId });
    }
  }
  if (attempt) await admin.from("signup_attempts").update({ ok: true }).eq("id", attempt);
  await admin.from("platform_audit").insert({ actor: byAdmin ? me!.id : created.user.id, actor_email: byAdmin ? me!.email : email, gym_id: gymId, action: byAdmin ? "gym_added" : "gym_signed_up", detail: { slug, members, ...(byAdmin ? {} : { terms_version: await termsVersion(admin) }) } });

  if (byAdmin) redirect(`/platform/gyms/${gymId}?added=1`);
  await supabase.auth.signInWithPassword({ email, password });
  redirect("/admin?welcome=1");
}

/** Which version of the terms the owner agreed to (their "last updated" date). */
async function termsVersion(admin: ReturnType<typeof supabaseAdmin>) {
  const { data } = await admin.from("platform_settings").select("legal_updated").eq("id", true).maybeSingle();
  return data?.legal_updated ?? null;
}
