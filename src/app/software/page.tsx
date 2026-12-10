import { getProduct } from "@/lib/product";
import { ProductPage } from "./product-page";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const p = await getProduct();
  return { title: `${p.name}: gym management software`, description: "Memberships, booking, check-in, workouts, leaderboards, leads, texting, store and payroll in one app." };
}

export default function SoftwarePage() {
  return <ProductPage />;
}
