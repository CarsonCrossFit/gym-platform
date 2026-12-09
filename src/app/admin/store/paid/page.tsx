import { requireContext, DESK } from "@/lib/context";
import { PageHeader, Card } from "@/components/ui";
import { FinishCheckout } from "./finish";

export const metadata = { title: "Card payment" };

export default async function PaidPage({ searchParams }: { searchParams: Promise<{ order?: string; session?: string; cancelled?: string }> }) {
  await requireContext(DESK);
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Card payment" />
      <Card className="p-5">
        <FinishCheckout order={sp.order ?? ""} session={sp.session ?? ""} cancelled={!!sp.cancelled} />
      </Card>
    </>
  );
}
