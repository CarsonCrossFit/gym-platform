import { supabaseServer } from "@/lib/supabase/server";
import { recordingAudio } from "@/lib/calls";

export const dynamic = "force-dynamic";

/** A voicemail or recorded call, played in the app. Only staff who can see the call (RLS) get it. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const supabase = await supabaseServer();
  const { data } = await supabase.from("calls").select("gym_id, recording_sid").eq("id", id).maybeSingle();
  if (!data?.recording_sid) return new Response("Not found", { status: 404 });
  const r = await recordingAudio(data.gym_id, data.recording_sid);
  if (!r) return new Response("The recording isn't available.", { status: 502 });
  return new Response(r.body, { headers: { "content-type": "audio/mpeg", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
}
