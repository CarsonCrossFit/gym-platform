import { ComingSoon } from "@/components/coming-soon";
export const metadata = { title: "Store" };
export default function Page() {
  return <ComingSoon title="Store" phase={7} items={["Products with sizes and stock", "Front-desk point of sale", "Member app store and pre-orders"]} />;
}
