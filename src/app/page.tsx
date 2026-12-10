import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getContext, homeFor } from "@/lib/context";
import { supabaseAdmin } from "@/lib/supabase/server";
import { isProductHost } from "@/lib/product";
import { ProductPage } from "./software/product-page";

export default async function Home() {
  // On the product's own domain (PRODUCT_HOSTS), "/" is the product page for visitors.
  const h = await headers();
  const product = isProductHost(h.get("x-forwarded-host") ?? h.get("host"));
  const ctx = await getContext();
  if (ctx) redirect(homeFor(ctx.role));
  if (product) return <ProductPage />;
  const { count } = await supabaseAdmin().from("gyms").select("id", { count: "exact", head: true });
  redirect(count ? "/login" : "/setup");
}
