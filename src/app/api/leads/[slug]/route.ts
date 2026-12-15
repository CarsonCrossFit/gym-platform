import { NextResponse, after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { parseLeadPayload } from "@/lib/crm-text";
import { afterNewLead } from "@/lib/crm";
import { leadKey } from "@/lib/lead-key";

// Lead webhook for Zapier / Make / Facebook & Instagram lead ads / website builders.
// POST JSON (or form data) to /api/leads/<gym>?key=<key>  (or header x-api-key).
async function gymFor(slug: string, key: string | null) {
  if (!key) return null;
  const { data: gym } = await supabaseAdmin().from("gyms").select("id").eq("slug", slug).maybeSingle();
  if (!gym) return null;
  return (await leadKey(gym.id)) === key ? gym.id : null;
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const gymId = await gymFor(slug, req.headers.get("x-api-key") ?? url.searchParams.get("key"));
  if (!gymId) return NextResponse.json({ ok: false, error: "Wrong gym or key" }, { status: 401 });
  let body: Record<string, unknown> = {};
  const type = req.headers.get("content-type") ?? "";
  try {
    body = type.includes("application/json") ? await req.json() : Object.fromEntries((await req.formData()).entries());
  } catch {
    return NextResponse.json({ ok: false, error: "Send JSON or form data" }, { status: 400 });
  }
  // Meta sends { entry: [{ changes: [{ value: {...} }] }] }
  const entries = (body.entry as { changes?: { value?: Record<string, unknown> }[] }[] | undefined)?.flatMap((e) => e.changes ?? []).map((c) => c.value ?? {});
  const leads = entries?.length ? entries : [body];
  const out = [];
  for (const raw of leads) {
    const p = parseLeadPayload(raw);
    const { data, error } = await supabaseAdmin().rpc("submit_lead", {
      p_gym: gymId,
      p_data: { ...p, source: p.source || url.searchParams.get("source") || "Zapier / webhook", consent_source: p.source || "lead webhook" },
    });
    if (error) { out.push({ ok: false, error: error.message }); continue; }
    const r = data as { ok: boolean; lead_id?: string; person_id?: string; duplicate?: boolean; message?: string; created?: boolean; existing_member?: boolean };
    out.push(r);
    // what they typed in a "message" box goes to the Messages inbox, so someone answers it
    if (r.ok && !r.duplicate && r.person_id && p.message.trim()) {
      const byEmail = !!p.email.trim();
      await supabaseAdmin().from("activities").insert({
        gym_id: gymId, person_id: r.person_id, kind: byEmail ? "email" : "text", direction: "in", status: "received",
        subject: byEmail ? `Message from ${p.source || "your website form"}` : null, body: p.message.trim().slice(0, 4000),
        meta: { via: "form", source: p.source || url.searchParams.get("source") || "webhook" },
      });
    }
    if (r.ok) after(() => afterNewLead(r, gymId));
  }
  const ok = out.every((r) => r.ok);
  return NextResponse.json(leads.length === 1 ? out[0] : { ok, results: out }, { status: ok ? 200 : 422 });
}

// Meta's webhook check: GET ?hub.mode=subscribe&hub.verify_token=<key>&hub.challenge=123
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = new URL(req.url);
  const gymId = await gymFor(slug, u.searchParams.get("hub.verify_token") ?? u.searchParams.get("key"));
  if (!gymId) return new NextResponse("Wrong gym or key", { status: 401 });
  const challenge = u.searchParams.get("hub.challenge");
  return challenge ? new NextResponse(challenge) : NextResponse.json({ ok: true, message: "Lead webhook is ready. POST leads here." });
}
