import QRCode from "qrcode";
import { requireContext } from "@/lib/context";
import { myFamily } from "@/lib/member";
import { supabaseServer } from "@/lib/supabase/server";

export const metadata = { title: "Check-in code" };

/** The member's personal QR code. The kiosk scans it to check them in. */
export default async function CheckinCode() {
  const ctx = await requireContext();
  const { family } = await myFamily(ctx);
  const supabase = await supabaseServer();
  const { data } = family.length ? await supabase.from("people").select("id, first_name, last_name, checkin_code").in("id", family.map((f) => f.id)) : { data: [] };
  const people = (data ?? []).sort((a, b) => (a.id === ctx.personId ? -1 : b.id === ctx.personId ? 1 : 0));
  const codes = await Promise.all(people.map(async (p) => ({ ...p, svg: await QRCode.toString(`gymos-checkin:${p.checkin_code}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b0b0c", light: "#ffffff" } }) })));
  return (
    <div className="space-y-5 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Check-in code</h1>
      <p className="text-sm text-muted -mt-3">Hold it up to the front desk tablet. Turn your screen brightness up if it doesn&apos;t scan.</p>
      {codes.map((c) => (
        <div key={c.id} className="rounded-3xl border border-line bg-white p-6 shadow-sm">
          <div className="mx-auto w-full max-w-[280px] [&_svg]:w-full [&_svg]:h-auto" dangerouslySetInnerHTML={{ __html: c.svg }} />
          <p className="mt-3 text-lg font-bold">{c.first_name} {c.last_name}</p>
        </div>
      ))}
    </div>
  );
}
