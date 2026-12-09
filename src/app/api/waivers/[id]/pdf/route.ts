import { NextResponse } from "next/server";
import { getContext } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { buildWaiverPdf } from "@/lib/waiver-pdf";

// Serves the saved PDF of a signed waiver. The row is read with the viewer's own
// permissions first, so people only get waivers they're allowed to see.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in first", { status: 401 });
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: s } = await supabase.from("waiver_signatures").select("*, waiver_templates(title, body, version), people!waiver_signatures_person_id_fkey(first_name, last_name, birthday)").eq("id", id).single();
  if (!s) return new NextResponse("Not found", { status: 404 });
  const p = s.people as { first_name: string; last_name: string; birthday: string | null };
  const headers = { "content-type": "application/pdf", "content-disposition": `inline; filename="waiver-${p.last_name}-${p.first_name}.pdf"` };
  if (s.pdf_path) {
    const { data: file } = await supabaseAdmin().storage.from("waivers").download(s.pdf_path);
    if (file) return new NextResponse(Buffer.from(await file.arrayBuffer()), { headers });
  }
  const bytes = await buildWaiverPdf({
    gymName: ctx.gymName,
    tz: ctx.settings.contact.timezone || "America/Los_Angeles",
    t: s.waiver_templates as { title: string; body: string; version: number },
    p,
    s,
  });
  return new NextResponse(Buffer.from(bytes), { headers });
}
