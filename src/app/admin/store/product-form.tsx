"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea, Toggle, Badge } from "@/components/ui";
import { SubmitButton, Result } from "@/components/form-bits";
import { CATEGORIES, type Product, type Variant } from "@/lib/store";
import { saveProduct, adjustStock, archiveProduct } from "./actions";
import { Plus, Check, Loader2 } from "lucide-react";

const dollars = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2).replace(/\.00$/, ""));

export function ProductForm({ product }: { product: Product | null }) {
  const [state, action] = useActionState(saveProduct, null);
  const router = useRouter();
  const [preorder, setPreorder] = useState(product?.preorder ?? false);
  useEffect(() => { if (state?.ok) router.push("/admin/store?tab=products"); }, [state, router]);
  const lines = product?.product_variants.map((v) => `${v.label} | ${v.stock}${v.price_cents != null ? ` | ${dollars(v.price_cents)}` : ""}`).join("\n") ?? "";
  return (
    <form action={action} className="px-5 pb-5 space-y-4">
      {product && <input type="hidden" name="id" value={product.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input name="name" defaultValue={product?.name} required placeholder="Gym tee" /></Field>
        <Field label="Category">
          <Select name="category" defaultValue={product?.category ?? "apparel"}>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select>
        </Field>
        <Field label="Price ($)"><Input name="price" inputMode="decimal" defaultValue={dollars(product?.price_cents)} required placeholder="28" /></Field>
        <Field label="Sale price ($)" hint="Leave empty for no sale."><Input name="sale_price" inputMode="decimal" defaultValue={dollars(product?.sale_price_cents)} placeholder="22" /></Field>
        <Field label="Sale ends" hint="Leave empty to keep the sale on."><Input type="date" name="sale_ends_on" defaultValue={product?.sale_ends_on ?? ""} /></Field>
        <Field label="Warn me when stock gets to"><Input name="low_stock_at" inputMode="numeric" defaultValue={product?.low_stock_at ?? 3} /></Field>
      </div>
      <Field label="Sizes or flavors, with how many you have" hint={'One per line: name | how many | price (only if different). Example: "M | 8" or "XL | 4 | 30". One line like "One size | 24" if it has no sizes.'}>
        <Textarea name="variants" rows={5} defaultValue={lines} placeholder={"S | 6\nM | 8\nL | 8\nXL | 4"} className="font-mono text-sm py-2" />
      </Field>
      <Field label="Photo link" hint="Optional. A link starting with https://"><Input name="photo_url" defaultValue={product?.photo_url ?? ""} placeholder="https://…" /></Field>
      <Field label="Description"><Textarea name="description" rows={2} defaultValue={product?.description ?? ""} /></Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <Toggle name="track_stock" defaultChecked={product?.track_stock ?? true} label="Count stock" hint="Turn off for things you never run out of." />
        <Toggle name="visible_in_app" defaultChecked={product?.visible_in_app ?? true} label="Show in the member app" />
        <Toggle name="tab_ok" defaultChecked={product?.tab_ok ?? false} label="Can be charged to their account" hint="For drinks and snacks. Billed monthly." />
        <label className="flex items-start gap-3 rounded-xl border border-line p-3 cursor-pointer">
          <input type="checkbox" name="preorder" className="h-5 w-5 mt-0.5 accent-[var(--brand)]" checked={preorder} onChange={(e) => setPreorder(e.target.checked)} />
          <span><span className="font-medium text-sm">Pre-order</span><span className="block text-xs text-muted">Sell before it arrives; it&apos;s picked up later.</span></span>
        </label>
      </div>
      {preorder && <Field label="Pre-order note" hint="Shown to members."><Input name="preorder_note" defaultValue={product?.preorder_note ?? ""} placeholder="Ships the week of Jan 12" /></Field>}
      <Result state={state} />
      <SubmitButton>{product ? "Save changes" : "Add product"}</SubmitButton>
    </form>
  );
}

/** Per-size stock with a quick "+ add" (restock) and "set count" control. */
export function StockControls({ product }: { product: Product }) {
  if (!product.track_stock) return <p className="text-sm text-muted mt-1">Stock isn&apos;t counted.</p>;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {product.product_variants.map((v) => <VariantStock key={v.id} v={v} low={product.low_stock_at} preorder={product.preorder} />)}
    </div>
  );
}

function VariantStock({ v, low, preorder }: { v: Variant; low: number; preorder: boolean }) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState("");
  const [mode, setMode] = useState<"restock" | "count">("restock");
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const tone = v.stock <= 0 ? (preorder ? "violet" : "red") : v.stock <= low ? "yellow" : "gray";
  const save = () => start(async () => { const r = await adjustStock(v.id, Number(n), mode); setMsg(r); if (r.ok) { setOpen(false); setN(""); } });
  return (
    <span className="inline-flex items-center gap-1" data-variant={v.label}>
      <button onClick={() => setOpen((o) => !o)} className="rounded-full" aria-label={`Stock for ${v.label}`}>
        <Badge tone={tone}>{v.label}: <span className="tabular-nums" data-stock>{v.stock}</span>{preorder && v.stock < 0 ? " (to order)" : ""}</Badge>
      </button>
      {open && (
        <span className="inline-flex items-center gap-1">
          <Select value={mode} onChange={(e) => setMode(e.target.value as "restock" | "count")} className="h-8 w-28 text-xs py-0">
            <option value="restock">Add</option><option value="count">Set count to</option>
          </Select>
          <Input value={n} onChange={(e) => setN(e.target.value)} inputMode="numeric" className="h-8 w-16 text-sm" aria-label="How many" />
          <Button size="sm" onClick={save} disabled={pending || n === ""}>{pending ? <Loader2 size={14} className="animate-spin" /> : mode === "restock" ? <Plus size={14} /> : <Check size={14} />}</Button>
        </span>
      )}
      {msg?.error && <span className="text-xs text-red-700">{msg.error}</span>}
    </span>
  );
}

export function ArchiveButton({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await archiveProduct(id, !active); })}>{active ? "Take off sale" : "Put back on sale"}</Button>;
}
