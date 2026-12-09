"use server";
import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";

export async function createGym(_: unknown, fd: FormData) {
  const admin = supabaseAdmin();
  const { count } = await admin.from("gyms").select("id", { count: "exact", head: true });
  if (count) return { error: "This app is already set up. Sign in instead." };

  const gymName = String(fd.get("gym_name") || "").trim();
  const first = String(fd.get("first_name") || "").trim();
  const last = String(fd.get("last_name") || "").trim();
  const email = String(fd.get("email") || "").trim().toLowerCase();
  const password = String(fd.get("password") || "");
  if (!gymName || !first || !email) return { error: "Please fill in every field." };
  if (password.length < 8) return { error: "Use a password with at least 8 characters." };

  const slug = gymName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "gym";
  const { data: created, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
  if (uErr || !created.user) return { error: uErr?.message ?? "Could not create your account." };

  const { data: gymId, error: gErr } = await admin.rpc("create_gym", {
    p_slug: slug, p_name: gymName, p_owner: created.user.id, p_owner_email: email, p_first: first, p_last: last,
  });
  if (gErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: gErr.message };
  }
  if (fd.get("sample") === "on") {
    await admin.rpc("seed_sample_data", { p_gym: gymId });
    await admin.rpc("seed_sample_billing", { p_gym: gymId });
    await admin.rpc("seed_sample_schedule", { p_gym: gymId });
    await admin.rpc("seed_sample_leads", { p_gym: gymId });
    await admin.rpc("seed_sample_comms", { p_gym: gymId });
    await admin.rpc("seed_sample_staff", { p_gym: gymId });
    await admin.rpc("seed_sample_phase7", { p_gym: gymId });
  }

  const supabase = await supabaseServer();
  await supabase.auth.signInWithPassword({ email, password });
  redirect("/admin?welcome=1");
}
