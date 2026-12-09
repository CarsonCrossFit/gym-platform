import "server-only";
import { createHash } from "crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { supabaseAdmin } from "@/lib/supabase/server";

export type WaiverPdfInput = {
  gymName: string;
  tz: string;
  t: { title: string; body: string; version: number };
  p: { first_name: string; last_name: string; birthday: string | null };
  s: { id: string; signer_name: string; signer_relation: string; signed_at: string; ip: string | null; user_agent: string | null; signature_png: string };
};

/** Builds the signed waiver PDF from the stored text + signature. */
export async function buildWaiverPdf({ gymName, tz, t, p, s }: WaiverPdfInput): Promise<Uint8Array> {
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
  line(gymName, bold, 12, rgb(0.4, 0.4, 0.4));
  line(`${t.title} (version ${t.version || "older"})`, bold, 16);
  y -= 4;
  wrap(t.body);
  y -= 12;
  if (y < M + 170) { page = pdf.addPage([W, H]); y = H - M; }
  line(`Participant: ${p.first_name} ${p.last_name}${p.birthday ? ` (born ${p.birthday})` : ""}`, bold);
  line(`Signed by: ${s.signer_name}${s.signer_relation === "guardian" ? " (parent / guardian)" : ""}`);
  line(`Signed at: ${new Date(s.signed_at).toLocaleString("en-US", { timeZone: tz })} (${tz})`);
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
  return pdf.save();
}

/** Builds the PDF and saves it to the private "waivers" bucket. Never throws: a failed save
 *  just means the PDF is built on demand when someone opens it. */
export async function saveWaiverPdf(input: WaiverPdfInput & { gymId: string; personId: string }) {
  try {
    const bytes = await buildWaiverPdf(input);
    const path = `${input.gymId}/${input.personId}/${input.s.id}.pdf`;
    const admin = supabaseAdmin();
    const { error } = await admin.storage.from("waivers").upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (error) return null;
    const sha = createHash("sha256").update(bytes).digest("hex");
    await admin.from("waiver_signatures").update({ pdf_path: path, pdf_sha256: sha }).eq("id", input.s.id);
    return path;
  } catch {
    return null;
  }
}
