import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";

// Builds the signed waiver PDF on demand from the stored text + signature (so it's always an exact record).
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in first", { status: 401 });
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: s } = await supabase.from("waiver_signatures").select("*, waiver_templates(title, body, version), people!waiver_signatures_person_id_fkey(first_name, last_name, birthday)").eq("id", id).single();
  if (!s) return new NextResponse("Not found", { status: 404 });
  const t = s.waiver_templates as { title: string; body: string; version: number };
  const p = s.people as { first_name: string; last_name: string; birthday: string | null };

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 56, size = 10.5, lh = 15;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const clean = (str: string) => str.replace(/[^\x20-\x7E\n]/g, (c) => ({ "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "•": "*" }[c] ?? ""));
  const line = (text: string, f = font, sz = size, color = rgb(0.1, 0.1, 0.1)) => {
    if (y < M + 20) { page = pdf.addPage([W, H]); y = H - M; }
    page.drawText(clean(text), { x: M, y, size: sz, font: f, color });
    y -= sz === size ? lh : sz + 6;
  };
  const wrap = (text: string, f = font, sz = size) => {
    for (const para of text.split(/\n/)) {
      if (!para.trim()) { y -= lh / 2; continue; }
      let cur = "";
      for (const w of clean(para).split(/\s+/)) {
        const next = cur ? `${cur} ${w}` : w;
        if (f.widthOfTextAtSize(next, sz) > W - 2 * M) { line(cur, f, sz); cur = w; } else cur = next;
      }
      if (cur) line(cur, f, sz);
    }
  };
  line(ctx.gymName, bold, 12, rgb(0.4, 0.4, 0.4));
  line(`${t.title} (version ${t.version || "older"})`, bold, 16);
  y -= 4;
  wrap(t.body);
  y -= 12;
  if (y < M + 170) { page = pdf.addPage([W, H]); y = H - M; }
  line(`Participant: ${p.first_name} ${p.last_name}${p.birthday ? ` (born ${p.birthday})` : ""}`, bold);
  line(`Signed by: ${s.signer_name}${s.signer_relation === "guardian" ? " (parent / guardian)" : ""}`);
  line(`Signed at: ${new Date(s.signed_at).toLocaleString("en-US", { timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })} (${ctx.settings.contact.timezone || "America/Los_Angeles"})`);
  if (s.ip) line(`IP address: ${s.ip}`);
  if (s.user_agent) wrap(`Device: ${s.user_agent}`, font, 8);
  try {
    const png = await pdf.embedPng(Buffer.from(s.signature_png.split(",")[1], "base64"));
    const scale = Math.min(240 / png.width, 90 / png.height);
    y -= 96;
    page.drawImage(png, { x: M, y, width: png.width * scale, height: png.height * scale });
    page.drawLine({ start: { x: M, y: y - 4 }, end: { x: M + 260, y: y - 4 }, thickness: 0.6, color: rgb(0.6, 0.6, 0.6) });
  } catch { /* sample rows have placeholder signatures */ }
  page.drawText(`Record ${s.id}`, { x: M, y: 30, size: 7, font, color: rgb(0.55, 0.55, 0.55) });
  const bytes = await pdf.save();
  return new NextResponse(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="waiver-${p.last_name}-${p.first_name}.pdf"` },
  });
}
