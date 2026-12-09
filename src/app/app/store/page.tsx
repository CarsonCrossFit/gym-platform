import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, Card } from "@/components/ui";
import { money, fmtDate } from "@/lib/utils";
import { localDate } from "@/lib/time";
import { ORDER_STATUS, type Product } from "@/lib/store";
import { AppStore } from "./store-client";

export const metadata = { title: "Store" };

export default async function StorePage() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const { me } = await myFamily(ctx);
  if (ctx.settings.rules.store_app_enabled === false) return <Card className="p-6 text-center text-muted">The store is at the front desk for now.</Card>;
  const [{ data: prods }, { data: orders }] = await Promise.all([
    supabase.from("products").select("*, product_variants(*)").eq("gym_id", ctx.gymId).eq("is_active", true).eq("visible_in_app", true).order("sort_order").order("name"),
    me ? supabase.from("orders").select("id, number, status, total_cents, created_at, order_items(name, qty)").eq("person_id", me.id).order("created_at", { ascending: false }).limit(10) : Promise.resolve({ data: [] }),
  ]);
  const products = ((prods ?? []) as Product[]).map((p) => ({ ...p, product_variants: p.product_variants.filter((v) => v.is_active).sort((a, b) => a.sort_order - b.sort_order) }));
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black tracking-tight">Store</h1>
      {!me ? <Card className="p-6 text-center text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</Card> : (
        <AppStore products={products} personId={me.id} today={localDate(new Date(), tz)} tabOn={ctx.settings.rules.store_tab_enabled !== false} />
      )}
      {(orders?.length ?? 0) > 0 && (
        <section>
          <h2 className="font-semibold mb-2">My orders</h2>
          <Card><ul className="divide-y divide-line">
            {(orders as unknown as { id: string; number: number; status: string; total_cents: number; created_at: string; order_items: { name: string; qty: number }[] }[]).map((o) => (
              <li key={o.id} className="px-4 py-3 text-sm">
                <div className="flex items-center gap-2"><span className="font-semibold">#{o.number}</span><Badge tone={ORDER_STATUS[o.status]?.tone ?? "gray"}>{ORDER_STATUS[o.status]?.label ?? o.status}</Badge><span className="ml-auto font-semibold">{money(o.total_cents)}</span></div>
                <p className="text-muted mt-0.5">{o.order_items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")} · {fmtDate(o.created_at, tz)}</p>
              </li>
            ))}
          </ul></Card>
        </section>
      )}
    </div>
  );
}
