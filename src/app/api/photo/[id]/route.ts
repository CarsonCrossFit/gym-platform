import { supabaseAdmin } from "@/lib/supabase/server";

/**
 * A profile photo someone added on the Me tab. The link carries the photo's hash (people.photo_url), so it only
 * works for whoever was handed that link, and a new photo gets a new link (cached for good).
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = new URL(req.url).searchParams.get("v") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f]{8,64}$/.test(v)) return new Response("Not found", { status: 404 });
  const { data } = await supabaseAdmin().from("person_photos").select("hash, mime, b64").eq("person_id", id).maybeSingle();
  if (!data || data.hash !== v) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(data.b64, "base64"), {
    headers: { "Content-Type": data.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
