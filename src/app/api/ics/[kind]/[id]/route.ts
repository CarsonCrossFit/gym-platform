import { NextResponse } from "next/server";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { icsEvent } from "@/lib/time";

/** "Add to calendar" file for a class booking or an appointment. Row Level Security limits it to the person's own. */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in first", { status: 401 });
  const { kind, id } = await params;
  const supabase = await supabaseServer();
  const where = [ctx.settings.contact.address, ctx.settings.contact.city].filter(Boolean).join(", ") || ctx.gymName;
  let ev: Parameters<typeof icsEvent>[0] | null = null;
  if (kind === "booking") {
    const { data } = await supabase.from("bookings").select("id, class_sessions(name, starts_at, ends_at, room)").eq("id", id).maybeSingle();
    const s = data?.class_sessions as unknown as { name: string; starts_at: string; ends_at: string; room: string | null } | undefined;
    if (s) ev = { uid: `${id}@gymos`, title: `${s.name} at ${ctx.gymName}`, start: new Date(s.starts_at), end: new Date(s.ends_at), location: where, description: "Can't make it? Cancel in the app so someone on the waitlist can go." };
  } else if (kind === "appointment") {
    const { data } = await supabase.from("appointments").select("id, starts_at, ends_at, resources(name)").eq("id", id).maybeSingle();
    if (data) ev = { uid: `${id}@gymos`, title: `${(data.resources as unknown as { name: string }).name} at ${ctx.gymName}`, start: new Date(data.starts_at), end: new Date(data.ends_at), location: where };
  }
  if (!ev) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(icsEvent(ev), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="class.ics"` } });
}
