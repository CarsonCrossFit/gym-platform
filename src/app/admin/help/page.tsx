import Link from "next/link";
import { requireContext, DESK } from "@/lib/context";
import { Card, PageHeader } from "@/components/ui";
import { GUIDES } from "@/lib/help-guides";
import { ArrowRight } from "lucide-react";
import { siteUrl } from "@/lib/site";

export const metadata = { title: "Help" };

export default async function HelpPage() {
  const ctx = await requireContext(DESK);
  const mine = ctx.role === "owner" ? "owner" : ctx.role === "manager" ? "manager" : "front_desk";
  return (
    <>
      <PageHeader title="Help" subtitle="A one-page guide for each role. Share the link with new staff, or print it for the front desk." />
      <div className="grid sm:grid-cols-2 gap-4">
        {GUIDES.map((g) => (
          <Link key={g.key} href={`/admin/help/${g.key}`} className="group" data-testid={`guide-${g.key}`}>
            <Card className="p-5 h-full transition group-hover:shadow-md group-hover:-translate-y-0.5">
              <p className="font-semibold flex items-center justify-between">{g.title}{g.key === mine && <span className="text-xs font-medium text-brand-strong">Yours</span>}</p>
              <p className="text-sm text-muted mt-1">{g.intro}</p>
              <p className="text-sm font-medium text-brand-strong mt-3 inline-flex items-center gap-1">Open<ArrowRight size={14} /></p>
            </Card>
          </Link>
        ))}
      </div>
      <p className="text-sm text-muted mt-4">Coaches find theirs in the coach app under Help ({siteUrl().replace(/^https?:\/\//, "")}/coach/help).</p>
    </>
  );
}
