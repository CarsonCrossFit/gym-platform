"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Badge, Card } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { money, cn } from "@/lib/utils";
import { priceOf, type Product } from "@/lib/store";
import { placeOrder } from "./actions";
import { Minus, Plus, ShoppingBag, Loader2 } from "lucide-react";

type Line = { variant: string; qty: number; name: string; cents: number; tabOk: boolean; preorder: boolean };

export function AppStore({ products, personId, today, tabOn }: { products: Product[]; personId: string; today: string; tabOn: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<Line[]>([]);
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const total = cart.reduce((s, l) => s + l.cents * l.qty, 0);
  const allTab = cart.length > 0 && cart.every((l) => l.tabOk);
  const add = (p: Product) => {
    const v = p.product_variants.find((x) => x.id === sel[p.id]) ?? (p.product_variants.length === 1 ? p.product_variants[0] : null);
    if (!v) { setState({ error: `Pick a size for ${p.name}.` }); return; }
    setState(null);
    setCart((c) => c.some((l) => l.variant === v.id) ? c.map((l) => (l.variant === v.id ? { ...l, qty: l.qty + 1 } : l))
      : [...c, { variant: v.id, qty: 1, name: p.product_variants.length > 1 ? `${p.name} (${v.label})` : p.name, cents: priceOf(p, v, today).cents, tabOk: p.tab_ok, preorder: p.preorder }]);
  };
  const qty = (id: string, d: number) => setCart((c) => c.flatMap((l) => (l.variant !== id ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: l.qty + d }])));
  const order = (m: "account" | "pay_at_pickup") => start(async () => {
    const r = await placeOrder(cart.map((l) => ({ variant: l.variant, qty: l.qty })), personId, m);
    setState(r);
    if (r.ok) { setCart([]); router.refresh(); }
  });
  if (!products.length) return <Card className="p-6 text-center text-muted">Nothing in the store yet.</Card>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {products.map((p) => {
          const pr = priceOf(p, null, today);
          const stock = p.product_variants.reduce((s, v) => s + v.stock, 0);
          const out = p.track_stock && !p.preorder && stock <= 0;
          return (
            <Card key={p.id} className="p-3 flex flex-col" data-product={p.name}>
              {p.photo_url ? <img src={p.photo_url} alt="" className="h-28 w-full rounded-xl object-cover mb-2" /> : <div className="h-16 rounded-xl bg-bg grid place-items-center text-muted mb-2"><ShoppingBag size={22} /></div>}
              <p className="font-semibold leading-tight">{p.name}</p>
              <p className="text-sm">{money(pr.cents)}{pr.was != null && <s className="ml-1 text-muted">{money(pr.was)}</s>}</p>
              <div className="flex flex-wrap gap-1 mt-1">
                {p.preorder && <Badge tone="violet">Pre-order</Badge>}
                {pr.was != null && <Badge tone="red">Sale</Badge>}
                {out && <Badge>Sold out</Badge>}
              </div>
              {p.preorder && p.preorder_note && <p className="text-xs text-muted mt-1">{p.preorder_note}</p>}
              {p.product_variants.length > 1 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {p.product_variants.map((v) => {
                    const vOut = p.track_stock && !p.preorder && v.stock <= 0;
                    return <button key={v.id} disabled={vOut} onClick={() => setSel((s) => ({ ...s, [p.id]: v.id }))}
                      className={cn("h-8 min-w-9 px-2 rounded-lg border text-xs font-semibold disabled:opacity-30", sel[p.id] === v.id ? "bg-ink text-white border-ink" : "border-line")}>{v.label}</button>;
                  })}
                </div>
              )}
              <Button size="sm" variant="outline" className="mt-auto pt-0 mt-2" disabled={out} onClick={() => add(p)}><Plus size={14} />Add</Button>
            </Card>
          );
        })}
      </div>
      {cart.length > 0 && (
        <div className="sticky bottom-20 rounded-2xl border border-line bg-surface shadow-[var(--shadow-float)] p-4 space-y-3">
          <ul className="space-y-2" aria-label="Your order">
            {cart.map((l) => (
              <li key={l.variant} className="flex items-center gap-2 text-sm">
                <span className="flex-1">{l.name}{l.preorder ? " · pre-order" : ""}</span>
                <button aria-label="One less" onClick={() => qty(l.variant, -1)} className="h-8 w-8 grid place-items-center rounded-lg border border-line"><Minus size={14} /></button>
                <span className="w-5 text-center">{l.qty}</span>
                <button aria-label="One more" onClick={() => qty(l.variant, 1)} className="h-8 w-8 grid place-items-center rounded-lg border border-line"><Plus size={14} /></button>
                <span className="w-16 text-right tabular-nums">{money(l.cents * l.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between font-bold"><span>Total</span><span>{money(total)}</span></div>
          <div className="grid gap-2">
            {tabOn && allTab && <Button onClick={() => order("account")} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}Put it on my account</Button>}
            <Button variant={tabOn && allTab ? "outline" : "primary"} onClick={() => order("pay_at_pickup")} disabled={pending}>Pay at pickup</Button>
            {tabOn && !allTab && cart.some((l) => l.tabOk) && <p className="text-xs text-muted">Only drinks and snacks can go on your account.</p>}
          </div>
        </div>
      )}
      <Result state={state} />
    </div>
  );
}
