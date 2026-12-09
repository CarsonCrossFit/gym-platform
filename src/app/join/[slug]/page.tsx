import Link from "next/link";
import { notFound } from "next/navigation";
import { dollars as money } from "@/lib/utils";
import { intervalLabel } from "@/lib/billing-rules";
import { joinData, planBlurb } from "../data";
import { JoinShell } from "../shell";
import { ChevronRight } from "lucide-react";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const d = await joinData((await params).slug);
  return { title: d ? `Join ${d.name}` : "Join" };
}

export default async function JoinPlans({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await joinData(slug);
  if (!d) notFound();
  return (
    <JoinShell name={d.name} brand={d.brand}>
      <h1 className="text-2xl font-bold tracking-tight">Pick your plan</h1>
      <p className="text-muted mt-1">Sign up in about two minutes.{d.contact.website ? <> New to training? <a className="underline" href={d.contact.website}>Book an intro</a> first.</> : null}</p>
      <div className="mt-5 space-y-3">
        {d.plans.length === 0 && <p className="text-muted">No plans are open for online sign-up right now. Please contact the gym.</p>}
        {d.plans.map((p) => (
          <Link key={p.id} href={`/join/${slug}/${p.id}`} className="group flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-sm transition hover:shadow-md hover:border-brand active:scale-[.99]">
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-lg">{p.name}</p>
              <p className="text-sm text-muted">{p.description || planBlurb(p)}</p>
              {(p.signup_fee_cents > 0 || p.contract_months) && (
                <p className="text-xs text-muted mt-1">{p.signup_fee_cents > 0 ? `+ ${money(p.signup_fee_cents)} sign-up fee` : ""}{p.signup_fee_cents > 0 && p.contract_months ? " · " : ""}{p.contract_months ? `${p.contract_months}-month commitment` : ""}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold tracking-tight">{money(p.price_cents)}</p>
              <p className="text-xs text-muted">{intervalLabel(p.interval) ? intervalLabel(p.interval).replace("/", "per ").replace("mo", "month").replace("wk", "week").replace("yr", "year") : "one time"}</p>
            </div>
            <ChevronRight size={20} className="text-muted transition group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted text-center">Already a member? <Link href="/login" className="underline">Sign in</Link></p>
    </JoinShell>
  );
}
