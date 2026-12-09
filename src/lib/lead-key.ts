import "server-only";
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "./supabase/server";

/** Per-gym key for the lead webhook. Made on first use, kept in the server-only key table. */
export async function leadKey(gymId: string, rotate = false) {
  const admin = supabaseAdmin();
  const name = `lead_key:${gymId}`;
  if (!rotate) {
    const { data } = await admin.from("app_keys").select("value").eq("name", name).maybeSingle();
    if (data?.value) return data.value as string;
  }
  const value = randomBytes(18).toString("base64url");
  await admin.from("app_keys").upsert({ name, value }, { onConflict: "name" });
  return value;
}
