import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from "node:crypto";

// Seals a gym's own service credentials (e.g. its Twilio auth token) before they go into the database.
// Key: SECRETS_KEY (32 bytes, base64) if set, otherwise derived from the Supabase service role key, which
// already lives only on the server. Changing either key means gyms re-enter their credentials.

function key(): Buffer {
  const own = process.env.SECRETS_KEY ? Buffer.from(process.env.SECRETS_KEY, "base64") : null;
  if (own && own.length === 32) return own;
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("No key to protect saved credentials.");
  return Buffer.from(hkdfSync("sha256", base, "gym-platform", "gym-secrets-v1", 32));
}

export function seal(data: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function unseal<T>(sealed: string): T | null {
  try {
    const [v, iv, tag, enc] = sealed.split(".");
    if (v !== "v1") return null;
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8")) as T;
  } catch {
    return null;   // wrong key or tampered: treat as not connected
  }
}
