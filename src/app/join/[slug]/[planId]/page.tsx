import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { getContext } from "@/lib/context";
import { dollars as money } from "@/lib/utils";
import { intervalLabel } from "@/lib/billing-rules";
import { joinData, planBlurb } from "../../data";
import { JoinShell } from "../../shell";
import { DetailsForm } from "./details-form";

export const metadata = { title: "Join" };

export default async function JoinDetails({ params }: { params: Promise<{ slug: string; planId: string }> }) {
  const { slug, planId } = await params;
  const d = await joinData(slug);
  const plan = d?.plans.find((p) => p.id === planId);
  if (!d || !plan) notFound();
  const ctx = await getContext();
  if (ctx?.personId && ctx.gymId === d.gym.id) redirect(`/join/${slug}/${planId}/pay`);
  return (
    <JoinShell name={d.name} brand={d.brand} step={{ n: 1, of: 3, label: "Your details" }}>
      <Link href={`/join/${slug}`} className="text-sm text-muted">← Change plan</Link>
      <div className="mt-3 rounded-2xl border border-line bg-surface p-4 flex items-center justify-between gap-3">
        <div>
          <p className="font-semibold">{plan.name}</p>
          <p className="text-sm text-muted">{plan.description || planBlurb(plan)}</p>
        </div>
        <p className="text-xl font-semibold">{money(plan.price_cents)}<span className="text-sm font-normal text-muted">{intervalLabel(plan.interval)}</span></p>
      </div>
      <h1 className="text-2xl font-bold tracking-tight mt-6">Create your account</h1>
      <p className="text-muted mt-1 mb-5">You&apos;ll use this to book classes and manage your membership.</p>
      <DetailsForm slug={slug} planId={planId} gymName={d.name} />
    </JoinShell>
  );
}
