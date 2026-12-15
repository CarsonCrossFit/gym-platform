import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, PageHeader, Badge, Tabs, Notice, Empty, ButtonLink } from "@/components/ui";
import { money, fmtDateTime } from "@/lib/utils";
import { localDate } from "@/lib/time";
import { cardsReady } from "@/lib/stripe";
import { CATEGORIES, ORDER_STATUS, METHOD_LABEL, priceOf, type Product } from "@/lib/store";
import { Pos } from "./pos";
import { ProductForm, StockControls, ArchiveButton } from "./product-form";
import { OrderActions, StoreSettingsForm, BillTabsButton } from "./orders-client";
import { ShoppingBag, Plus, PackageOpen } from "lucide-react";

export const metadata = { title: "Store" };

type Sp = { tab?: string; edit?: string; status?: string };

export default async function StorePage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  const tab = ["sell", "products", "orders", "settings"].includes(sp.tab ?? "") ? sp.tab! : "sell";

  const [{ data: prodData }, { count: openN }] = await Promise.all([
    supabase.from("products").select("*, product_variants(*)").eq("gym_id", ctx.gymId).order("sort_order").order("name"),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId).in("status", ["pickup", "preorder", "awaiting_payment"]),
  ]);
  const products = ((prodData ?? []) as Product[]).map((p) => ({ ...p, product_variants: p.product_variants.filter((v) => v.is_active).sort((a, b) => a.sort_order - b.sort_order) }));
  const low = products.filter((p) => p.is_active && p.track_stock && !p.preorder).flatMap((p) => p.product_variants.filter((v) => v.stock <= p.low_stock_at).map((v) => ({ p, v })));

  return (
    <>
      <PageHeader title="Store" subtitle="Sell shirts, drinks and gear at the front desk, and let members order in the app." />
      <Tabs base="/admin/store" active={tab} tabs={[
        { key: "sell", label: "Sell" },
        { key: "products", label: "Products", count: products.filter((p) => p.is_active).length },
        { key: "orders", label: "Orders", count: openN ?? 0 },
        { key: "settings", label: "Settings" },
      ]} />
      {low.length > 0 && tab !== "settings" && (
        <div className="mt-4">
          <Notice tone="yellow" title={`${low.length} item${low.length === 1 ? " is" : "s are"} running low`}
            action={tab !== "products" ? <ButtonLink href="/admin/store?tab=products" size="sm" variant="outline">See stock</ButtonLink> : undefined}>
            {low.slice(0, 4).map(({ p, v }) => `${p.name}${p.product_variants.length > 1 ? ` (${v.label})` : ""}: ${v.stock} left`).join(" · ")}{low.length > 4 ? " …" : ""}
          </Notice>
        </div>
      )}
      <div className="mt-5">
        {tab === "sell" && (
          products.some((p) => p.is_active)
            ? <Pos products={products.filter((p) => p.is_active)} today={today} stripe={await cardsReady(ctx.gymId)} tabOn={ctx.settings.rules.store_tab_enabled !== false} isAdmin={["owner", "manager"].includes(ctx.role)} />
            : <Card><Empty icon={<ShoppingBag />} title="Nothing to sell yet" body="Add your first product: a shirt with sizes, a drink, a bar." action={<ButtonLink href="/admin/store?tab=products&edit=new"><Plus size={16} />Add a product</ButtonLink>} /></Card>
        )}
        {tab === "products" && <Products products={products} edit={sp.edit} today={today} />}
        {tab === "orders" && <Orders gymId={ctx.gymId} status={sp.status} tz={tz} stripe={await cardsReady(ctx.gymId)} />}
        {tab === "settings" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader title="Store settings" subtitle="What members can do in the app." /><StoreSettingsForm rules={ctx.settings.rules} /></Card>
            <Card>
              <CardHeader title="Account tabs" subtitle="Drinks and snacks charged to a member's account are billed once a month, on the 1st, to their card on file." />
              <TabSummary gymId={ctx.gymId} />
            </Card>
          </div>
        )}
      </div>
    </>
  );
}

function Products({ products, edit, today }: { products: Product[]; edit?: string; today: string }) {
  const editing = edit === "new" ? null : products.find((p) => p.id === edit);
  if (edit) {
    return (
      <Card>
        <CardHeader title={editing ? `Edit ${editing.name}` : "Add a product"} action={<Link href="/admin/store?tab=products" className="text-sm text-muted hover:underline">Close</Link>} />
        <ProductForm product={editing ?? null} />
      </Card>
    );
  }
  if (!products.length) return <Card><Empty icon={<PackageOpen />} title="No products yet" action={<ButtonLink href="/admin/store?tab=products&edit=new"><Plus size={16} />Add a product</ButtonLink>} /></Card>;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ButtonLink href="/admin/store?tab=products&edit=new"><Plus size={16} />Add a product</ButtonLink></div>
      {CATEGORIES.map((c) => {
        const list = products.filter((p) => p.category === c.key);
        if (!list.length) return null;
        return (
          <Card key={c.key}>
            <CardHeader title={c.label} />
            <ul className="divide-y divide-line">
              {list.map((p) => {
                const pr = priceOf(p, null, today);
                return (
                  <li key={p.id} className={`px-5 py-4 ${p.is_active ? "" : "opacity-60"}`}>
                    <div className="flex flex-wrap items-start gap-3">
                      {p.photo_url ? <img src={p.photo_url} alt="" className="h-14 w-14 rounded-xl object-cover border border-line" /> : <div className="h-14 w-14 rounded-xl bg-bg border border-line grid place-items-center text-muted"><ShoppingBag size={20} /></div>}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{p.name}</span>
                          <span className="text-sm">{money(pr.cents)}{pr.was != null && <s className="ml-1 text-muted">{money(pr.was)}</s>}</span>
                          {pr.was != null && <Badge tone="red">On sale{p.sale_ends_on ? ` until ${p.sale_ends_on.slice(5).replace("-", "/")}` : ""}</Badge>}
                          {p.preorder && <Badge tone="violet">Pre-order</Badge>}
                          {p.tab_ok && <Badge tone="blue">Can go on account</Badge>}
                          {!p.visible_in_app && <Badge>Front desk only</Badge>}
                          {!p.is_active && <Badge>Off sale</Badge>}
                        </div>
                        {p.preorder && p.preorder_note && <p className="text-sm text-muted mt-0.5">{p.preorder_note}</p>}
                        <StockControls product={p} />
                      </div>
                      <div className="flex gap-2">
                        <ButtonLink href={`/admin/store?tab=products&edit=${p.id}`} size="sm" variant="outline">Edit</ButtonLink>
                        <ArchiveButton id={p.id} active={p.is_active} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

type OrderRow = {
  id: string; number: number; status: string; method: string | null; total_cents: number; source: string; note: string | null; created_at: string;
  people: { first_name: string; last_name: string } | null; order_items: { name: string; qty: number; preorder: boolean }[];
};

async function Orders({ gymId, status, tz, stripe }: { gymId: string; status?: string; tz: string; stripe: boolean }) {
  const supabase = await supabaseServer();
  const filters: Record<string, string[]> = {
    open: ["pickup", "preorder", "awaiting_payment"], tab: ["tab"], done: ["paid", "picked_up", "billed"], refunded: ["refunded", "cancelled"],
  };
  const f = status && filters[status] ? status : "all";
  let q = supabase.from("orders").select("id, number, status, method, total_cents, source, note, created_at, people(first_name, last_name), order_items(name, qty, preorder)")
    .eq("gym_id", gymId).order("created_at", { ascending: false }).limit(100);
  if (f !== "all") q = q.in("status", filters[f]);
  const { data } = await q;
  const rows = (data ?? []) as unknown as OrderRow[];
  const chip = (key: string, label: string) => (
    <Link key={key} href={`/admin/store?tab=orders${key === "all" ? "" : `&status=${key}`}`}
      className={`inline-flex items-center h-9 px-3 rounded-full text-sm font-medium border ${f === key ? "bg-ink text-white border-ink" : "bg-surface border-line text-ink hover:bg-bg"}`}>{label}</Link>
  );
  return (
    <Card>
      <div className="flex flex-wrap gap-2 px-5 py-4 border-b border-line">
        {chip("all", "All")}{chip("open", "To pick up / waiting")}{chip("tab", "On account")}{chip("done", "Done")}{chip("refunded", "Refunded / cancelled")}
      </div>
      {!rows.length ? <Empty title="No orders here" body="Sales from the Sell tab and the member app show up here." /> : (
        <ul className="divide-y divide-line">
          {rows.map((o) => {
            const st = ORDER_STATUS[o.status] ?? { label: o.status, tone: "gray" as const };
            return (
              <li key={o.id} className="px-5 py-4 flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[220px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">#{o.number}</span>
                    <span>{o.people ? `${o.people.first_name} ${o.people.last_name}` : "Walk-in"}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {o.source === "app" && <Badge tone="brand">From the app</Badge>}
                  </div>
                  <p className="text-sm text-muted mt-0.5">
                    {o.order_items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}${i.preorder ? " (pre-order)" : ""}`).join(", ")}
                  </p>
                  <p className="text-xs text-muted mt-0.5">{fmtDateTime(o.created_at, tz)} · {o.method ? METHOD_LABEL[o.method] : ""}{o.note ? ` · “${o.note}”` : ""}</p>
                </div>
                <div className="font-semibold tabular-nums">{money(o.total_cents)}</div>
                <OrderActions id={o.id} status={o.status} method={o.method} stripe={stripe} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

async function TabSummary({ gymId }: { gymId: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("orders").select("total_cents, person_id, people(first_name, last_name)").eq("gym_id", gymId).eq("status", "tab");
  const by = new Map<string, { name: string; cents: number; n: number }>();
  for (const o of (data ?? []) as unknown as { total_cents: number; person_id: string; people: { first_name: string; last_name: string } | null }[]) {
    const cur = by.get(o.person_id) ?? { name: o.people ? `${o.people.first_name} ${o.people.last_name}` : "Someone", cents: 0, n: 0 };
    cur.cents += o.total_cents; cur.n++;
    by.set(o.person_id, cur);
  }
  const list = [...by.values()].sort((a, b) => b.cents - a.cents);
  return (
    <div className="px-5 pb-5 space-y-3">
      {list.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {list.map((t) => <li key={t.name} className="flex justify-between px-3 py-2 text-sm"><span>{t.name} <span className="text-muted">· {t.n} item{t.n === 1 ? "" : "s"}</span></span><span className="font-medium tabular-nums">{money(t.cents)}</span></li>)}
        </ul>
      ) : <p className="text-sm text-muted">No open tabs right now.</p>}
      <BillTabsButton disabled={!list.length} />
    </div>
  );
}
