"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useBackToClose } from "@/lib/use-back-close";
import { Button, Input, Badge, Avatar } from "@/components/ui";
import { Result } from "@/components/form-bits";
import { money, cn } from "@/lib/utils";
import { CATEGORIES, priceOf, type Product, type Variant } from "@/lib/store";
import { searchPeople } from "@/lib/booking-actions";
import { sell } from "./actions";
import { Minus, Plus, X, Banknote, CreditCard, Wallet, Gift, Loader2, UserRound, Smartphone, ShoppingBag } from "lucide-react";

type Line = { variant: string; qty: number; name: string; cents: number; preorder: boolean; tabOk: boolean; stock: number | null };
type Who = { id: string; name: string; photo_url: string | null } | null;

/** Front-desk point of sale: tap items, pick who (optional), pick how they pay. */
export function Pos({ products, today, stripe, tabOn, isAdmin }: { products: Product[]; today: string; stripe: boolean; tabOn: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [cat, setCat] = useState<string>("all");
  const [pick, setPick] = useState<Product | null>(null);
  useBackToClose(!!pick, () => setPick(null));
  const [cart, setCart] = useState<Line[]>([]);
  const [who, setWho] = useState<Who>(null);
  const [state, setState] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const cats = CATEGORIES.filter((c) => products.some((p) => p.category === c.key));
  const shown = products.filter((p) => cat === "all" || p.category === cat);
  const total = cart.reduce((s, l) => s + l.cents * l.qty, 0);
  const allTabOk = cart.length > 0 && cart.every((l) => l.tabOk);

  const add = (p: Product, v: Variant) => {
    const pr = priceOf(p, v, today);
    setState(null);
    setCart((c) => {
      const ex = c.find((l) => l.variant === v.id);
      if (ex) return c.map((l) => (l.variant === v.id ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { variant: v.id, qty: 1, name: p.product_variants.length > 1 ? `${p.name} (${v.label})` : p.name, cents: pr.cents, preorder: p.preorder, tabOk: p.tab_ok, stock: p.track_stock && !p.preorder ? v.stock : null }];
    });
    setPick(null);
  };
  const tap = (p: Product) => (p.product_variants.length === 1 ? add(p, p.product_variants[0]) : setPick(p));
  const qty = (id: string, d: number) => setCart((c) => c.flatMap((l) => (l.variant !== id ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: l.qty + d }])));
  const over = cart.find((l) => l.stock != null && l.qty > l.stock);

  // one sale per tap: a fast double tap can't charge twice
  const paying = useRef(false);
  const pay = (method: string) => {
    if (paying.current) return;
    paying.current = true;
    start(async () => {
      try {
        const r = await sell(cart.map((l) => ({ variant: l.variant, qty: l.qty })), who?.id ?? null, method);
        if (r.checkoutUrl) { window.location.href = r.checkoutUrl; return; }
        setState(r);
        if (r.ok) { setCart([]); setWho(null); router.refresh(); }
      } finally { paying.current = false; }
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px] items-start">
      <div>
        <div className="flex flex-wrap gap-2 mb-3">
          {[{ key: "all", label: "All" }, ...cats].map((c) => (
            <button key={c.key} onClick={() => setCat(c.key)}
              className={cn("h-9 px-3 rounded-full text-sm font-medium border", cat === c.key ? "bg-ink text-white border-ink" : "bg-surface border-line hover:bg-bg")}>{c.label}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {shown.map((p) => {
            const pr = priceOf(p, null, today);
            const stock = p.product_variants.reduce((s, v) => s + v.stock, 0);
            const out = p.track_stock && !p.preorder && stock <= 0;
            return (
              <button key={p.id} onClick={() => tap(p)} disabled={out} data-product={p.name}
                className="text-left rounded-lg border border-line bg-surface p-3 hover:border-brand transition disabled:opacity-50 min-h-28">
                {p.photo_url ? <img src={p.photo_url} alt="" className="h-20 w-full rounded-xl object-cover mb-2" /> : <div className="h-12 w-12 rounded-xl bg-bg grid place-items-center text-muted mb-2"><ShoppingBag size={20} /></div>}
                <div className="font-semibold leading-tight">{p.name}</div>
                <div className="text-sm mt-0.5">{money(pr.cents)}{pr.was != null && <s className="ml-1 text-muted">{money(pr.was)}</s>}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {p.preorder ? <Badge tone="violet">Pre-order</Badge> : out ? <Badge tone="red">Sold out</Badge> : p.track_stock && stock <= p.low_stock_at ? <Badge tone="yellow">{stock} left</Badge> : null}
                  {p.product_variants.length > 1 && <Badge>{p.product_variants.length} sizes</Badge>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface lg:sticky lg:top-4">
        <div className="px-4 py-3 border-b border-line"><h2 className="font-semibold">Sale</h2></div>
        <div className="p-4 space-y-3">
          <PersonPicker who={who} setWho={setWho} />
          {cart.length === 0 ? <p className="text-sm text-muted py-6 text-center">Tap an item to add it.</p> : (
            <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Cart">
              {cart.map((l) => (
                <li key={l.variant} className="flex items-center gap-2 px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{l.name}</div>
                    <div className="text-xs text-muted">{money(l.cents)}{l.preorder ? " · pre-order" : ""}{l.stock != null && l.qty > l.stock ? ` · only ${l.stock} left` : ""}</div>
                  </div>
                  <button aria-label={`One less ${l.name}`} onClick={() => qty(l.variant, -1)} className="h-9 w-9 grid place-items-center rounded-lg border border-line"><Minus size={14} /></button>
                  <span className="w-6 text-center tabular-nums">{l.qty}</span>
                  <button aria-label={`One more ${l.name}`} onClick={() => qty(l.variant, 1)} className="h-9 w-9 grid place-items-center rounded-lg border border-line"><Plus size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-between items-baseline">
            <span className="text-muted">Total</span>
            <span className="text-2xl font-bold tabular-nums" data-testid="pos-total">{money(total)}</span>
          </div>
          {over && <p className="text-sm text-red-700">Only {over.stock} of {over.name} on the shelf.</p>}
          <div className="grid grid-cols-2 gap-2">
            <PayBtn icon={<Banknote size={18} />} label="Cash" onClick={() => pay("cash")} disabled={!cart.length || pending || !!over} />
            <PayBtn icon={<Smartphone size={18} />} label="Card reader" hint="Run it on the reader, then tap" onClick={() => pay("terminal")} disabled={!cart.length || pending || !!over} />
            <PayBtn icon={<CreditCard size={18} />} label="Card on file" hint={!stripe ? "Needs Stripe" : !who ? "Pick a person" : undefined} onClick={() => pay("card_on_file")} disabled={!cart.length || pending || !who || !stripe || !!over} />
            <PayBtn icon={<CreditCard size={18} />} label="New card" hint={!stripe ? "Needs Stripe" : undefined} onClick={() => pay("new_card")} disabled={!cart.length || pending || !stripe || !!over} />
            {tabOn && <PayBtn icon={<Wallet size={18} />} label="Charge to account" hint={!who ? "Pick a person" : !allTabOk && cart.length ? "Drinks & snacks only" : "Billed on the 1st"} onClick={() => pay("account")} disabled={!cart.length || pending || !who || !allTabOk || !!over} />}
            {isAdmin && <PayBtn icon={<Gift size={18} />} label="Free" hint="Comp, no charge" onClick={() => pay("comp")} disabled={!cart.length || pending || !!over} />}
          </div>
          {pending && <p className="text-sm text-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Working…</p>}
          <Result state={state} />
        </div>
      </div>

      {pick && (
        <div className="fixed inset-0 z-50 bg-black/40 grid place-items-end sm:place-items-center" onClick={() => setPick(null)}>
          <div className="w-full sm:max-w-md bg-surface rounded-t-2xl sm:rounded-2xl p-5 pb-safe" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Pick a size for ${pick.name}`}>
            <div className="flex items-center mb-3"><h3 className="font-semibold flex-1">{pick.name}: pick a size</h3><button aria-label="Close" onClick={() => setPick(null)} className="h-9 w-9 grid place-items-center"><X size={18} /></button></div>
            <div className="grid grid-cols-3 gap-2">
              {pick.product_variants.map((v) => {
                const out = pick.track_stock && !pick.preorder && v.stock <= 0;
                return (
                  <button key={v.id} disabled={out} onClick={() => add(pick, v)}
                    className="h-16 rounded-lg border border-line hover:border-brand disabled:opacity-40 flex flex-col items-center justify-center">
                    <span className="font-semibold">{v.label}</span>
                    <span className="text-xs text-muted">{pick.preorder ? "pre-order" : pick.track_stock ? (out ? "sold out" : `${v.stock} left`) : ""}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PayBtn({ icon, label, hint, onClick, disabled }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button variant="outline" onClick={onClick} disabled={disabled} className="h-auto min-h-14 flex-col gap-0.5 py-2">
      <span className="flex items-center gap-2">{icon}{label}</span>
      {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
    </Button>
  );
}

function PersonPicker({ who, setWho }: { who: Who; setWho: (w: Who) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ id: string; first_name: string; last_name: string; photo_url: string | null }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => setRes(await searchPeople(q)), 200);
    return () => clearTimeout(t);
  }, [q]);
  const list = useMemo(() => (q.trim().length < 2 ? [] : res.slice(0, 6)), [res, q]);
  if (who) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2">
        <Avatar name={who.name} src={who.photo_url} size={28} />
        <span className="flex-1 text-sm font-medium">{who.name}</span>
        <button onClick={() => setWho(null)} className="text-sm text-muted hover:underline">Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <div className="relative">
        <UserRound size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Who's buying? (optional)" className="pl-9" aria-label="Who's buying" />
      </div>
      {list.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full rounded-xl border border-line bg-surface shadow-[var(--shadow-float)] overflow-hidden">
          {list.map((p) => (
            <li key={p.id}>
              <button className="w-full text-left flex items-center gap-2 px-3 py-2 hover:bg-bg" onClick={() => { setWho({ id: p.id, name: `${p.first_name} ${p.last_name}`, photo_url: p.photo_url }); setQ(""); setRes([]); }}>
                <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={24} />{p.first_name} {p.last_name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
