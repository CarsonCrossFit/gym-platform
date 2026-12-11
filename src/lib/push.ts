import "server-only";
import * as webpush from "web-push";
import { supabaseAdmin } from "./supabase/server";
import { siteUrl } from "./site";

let cached: { publicKey: string; privateKey: string } | null = null;

/** Web push keys. Made once and kept in the database (server-only table), so there's nothing to set up. */
export async function vapidKeys() {
  if (cached) return cached;
  const admin = supabaseAdmin();
  const { data } = await admin.from("app_keys").select("name, value").in("name", ["vapid_public", "vapid_private"]);
  const map = new Map((data ?? []).map((r) => [r.name, r.value]));
  if (map.get("vapid_public") && map.get("vapid_private")) {
    cached = { publicKey: map.get("vapid_public")!, privateKey: map.get("vapid_private")! };
    return cached;
  }
  const k = webpush.generateVAPIDKeys();
  await admin.from("app_keys").upsert([{ name: "vapid_public", value: k.publicKey }, { name: "vapid_private", value: k.privateKey }], { onConflict: "name", ignoreDuplicates: true });
  const { data: again } = await admin.from("app_keys").select("name, value").in("name", ["vapid_public", "vapid_private"]);
  const m2 = new Map((again ?? []).map((r) => [r.name, r.value]));
  cached = { publicKey: m2.get("vapid_public")!, privateKey: m2.get("vapid_private")! };
  return cached;
}

/** Sends a push to every device a login has turned notifications on for. Returns how many got it. */
export async function sendPush(userId: string, payload: { title: string; body: string; url?: string; icon?: string }) {
  const admin = supabaseAdmin();
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  if (!subs?.length) return 0;
  const keys = await vapidKeys();
  webpush.setVapidDetails(siteUrl().startsWith("https://") ? siteUrl() : "mailto:notifications@example.com", keys.publicKey, keys.privateKey);
  let n = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      n++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);   // phone unsubscribed
    }
  }
  return n;
}
