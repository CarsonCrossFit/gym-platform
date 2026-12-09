import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge, Empty } from "@/components/ui";
import { fmtDate, money } from "@/lib/utils";
import { PromoForm, PromoToggle } from "./promo-form";
import { TicketPercent } from "lucide-react";

export const metadata = { title: "Promo codes" };

export default async function PromosPage() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: promos } = await supabase.from("promo_codes").select("*").eq("gym_id", ctx.gymId).order("created_at", { ascending: false });
  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
      <Card>
        <CardHeader title="Promo codes" subtitle="Members type these at online checkout. Turn one off any time." />
        {!promos?.length ? <Empty icon={<TicketPercent size={22} />} title="No codes yet" body="Try one for bring-a-friend week or the bootcamp launch." /> : (
          <ul className="divide-y divide-line">
            {promos.map((p) => (
              <li key={p.id} className="px-5 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-mono font-semibold">{p.code} {!p.is_active && <Badge>Off</Badge>}</p>
                  <p className="text-xs text-muted">
                    {p.percent_off ? `${p.percent_off}% off` : `${money(p.amount_off_cents)} off`}{" "}
                    {p.duration === "once" ? "the first payment" : p.duration === "forever" ? "every payment" : `for ${p.duration_months} months`}
                    {p.max_redemptions ? ` · max ${p.max_redemptions} uses` : ""}{p.expires_at ? ` · ends ${fmtDate(p.expires_at)}` : ""}
                  </p>
                </div>
                <PromoToggle id={p.id} active={p.is_active} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <PromoForm />
    </div>
  );
}
