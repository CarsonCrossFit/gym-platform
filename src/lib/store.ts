// Store / point of sale shared bits.
export const CATEGORIES = [
  { key: "apparel", label: "Apparel" },
  { key: "drinks", label: "Drinks" },
  { key: "snacks", label: "Snacks" },
  { key: "supplements", label: "Supplements" },
  { key: "gear", label: "Gear" },
  { key: "other", label: "Other" },
] as const;

export type Variant = { id: string; product_id: string; label: string; size: string | null; color: string | null; sku: string | null; stock: number; price_cents: number | null; sort_order: number; is_active: boolean };
export type Product = {
  id: string; name: string; category: string; description: string | null; photo_url: string | null; price_cents: number;
  sale_price_cents: number | null; sale_ends_on: string | null; low_stock_at: number; track_stock: boolean; preorder: boolean;
  preorder_note: string | null; visible_in_app: boolean; tab_ok: boolean; is_active: boolean; sort_order: number;
  product_variants: Variant[];
};

export function priceOf(p: Pick<Product, "price_cents" | "sale_price_cents" | "sale_ends_on">, v?: Pick<Variant, "price_cents"> | null, today = new Date().toISOString().slice(0, 10)) {
  const onSale = p.sale_price_cents != null && (!p.sale_ends_on || today <= p.sale_ends_on);
  return { cents: onSale ? p.sale_price_cents! : v?.price_cents ?? p.price_cents, was: onSale ? v?.price_cents ?? p.price_cents : null };
}

export const ORDER_STATUS: Record<string, { label: string; tone: "green" | "yellow" | "gray" | "blue" | "red" | "violet" }> = {
  awaiting_payment: { label: "Waiting for card", tone: "yellow" },
  paid: { label: "Paid", tone: "green" },
  tab: { label: "On account", tone: "blue" },
  billed: { label: "Billed on tab", tone: "gray" },
  pickup: { label: "Pay at pickup", tone: "yellow" },
  preorder: { label: "Pre-order (paid)", tone: "violet" },
  picked_up: { label: "Picked up", tone: "gray" },
  refunded: { label: "Refunded", tone: "red" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash", card_on_file: "Card on file", new_card: "New card", terminal: "Card reader", account: "Charged to account",
  pay_at_pickup: "Pay at pickup", comp: "Free (comp)",
};
