import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { requireContext, DESK } from "@/lib/context";
import { siteUrl } from "@/lib/site";

// Printable "Get the app" poster (US Letter) with a QR code to the member app.
export async function GET() {
  const ctx = await requireContext(DESK);
  const name = ctx.settings.brand.name || ctx.gymName;
  const url = `${siteUrl()}/app`;
  const hex = (ctx.settings.brand.accent_color || "#e4572e").replace("#", "");
  const accent = rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
  const ink = rgb(0.09, 0.09, 0.11), muted = rgb(0.42, 0.42, 0.45);
  // Standard PDF fonts only cover basic characters
  const safe = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E]/g, "");

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${safe(name)} app poster`);
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612;
  const center = (text: string, y: number, size: number, f = font, color = ink) => {
    const t = safe(text);
    page.drawText(t, { x: (W - f.widthOfTextAtSize(t, size)) / 2, y, size, font: f, color });
  };
  const fit = (text: string, max: number, f = bold, start = 40) => { let s = start; while (s > 14 && f.widthOfTextAtSize(safe(text), s) > max) s -= 1; return s; };

  page.drawRectangle({ x: 0, y: 652, width: W, height: 140, color: accent });
  center(name, 730, fit(name, 520, bold, 34), bold, rgb(1, 1, 1));
  center("has its own app", 695, 22, font, rgb(1, 1, 1));

  center("Book classes  -  Check in  -  Today's workout  -  Your PRs", 610, 15, font, muted);

  const png = await QRCode.toBuffer(url, { margin: 1, width: 900, errorCorrectionLevel: "M" });
  const img = await pdf.embedPng(png);
  const size = 300;
  page.drawImage(img, { x: (W - size) / 2, y: 280, width: size, height: size });
  center("Scan with your phone camera", 245, 20, bold);
  center(url.replace(/^https?:\/\//, ""), 220, 13, font, muted);

  const steps = [
    ["1.", "Scan the code and tap \"Email me a link\"."],
    ["2.", "Use the email the gym has for you, then tap the link we send."],
    ["3.", "iPhone: Share button, then \"Add to Home Screen\"."],
    ["", "Android: the 3-dot menu in Chrome, then \"Install app\"."],
  ];
  let y = 170;
  for (const [n, s] of steps) {
    page.drawText(n, { x: 120, y, size: 13, font: bold, color: ink });
    page.drawText(safe(s), { x: 142, y, size: 13, font, color: ink });
    y -= 22;
  }
  center("Questions? Ask us at the front desk.", 50, 12, font, muted);

  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="app-poster.pdf"`, "Cache-Control": "private, no-store" } });
}
