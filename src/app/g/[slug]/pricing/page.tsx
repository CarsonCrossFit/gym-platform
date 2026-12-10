import { notFound } from "next/navigation";
import { publicOffer, planPrice } from "@/lib/public-gym";
import { PublicShell, IntroCta } from "../shell";
import { Check } from "lucide-react";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const o = await publicOffer((await params).slug);
  return { title: o ? `Pricing · ${o.gym.name}` : "Pricing" };
}

const KIND_ORDER = ["membership", "class_pack", "drop_in", "intro", "trial", "addon"];

export default async function PricingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const o = await publicOffer(slug);
  if (!o) notFound();
  const names = new Map(o.programs.map((p) => [p.key, p.name]));
  const plans = [...o.plans].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return (
    <PublicShell o={o} active="pricing">
      <div>
        <h1 className="text-4xl font-black tracking-tight">Pricing</h1>
        <p className="text-muted mt-2 text-lg">Every new member starts with a free intro so we can match you to the right plan.</p>
      </div>
      {plans.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <div key={p.name} className="rounded-3xl border border-line bg-surface p-6 flex flex-col">
              <p className="font-bold text-lg">{p.name}</p>
              <p className="text-3xl font-black mt-2">{planPrice(p)}</p>
              {p.description && <p className="text-sm text-muted mt-2">{p.description}</p>}
              <ul className="mt-4 space-y-1.5 text-sm flex-1">
                {p.sessions_per_week ? <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{p.sessions_per_week} classes a week</li> : p.kind === "membership" ? <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />Unlimited classes</li> : null}
                {p.pack_size ? <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{p.pack_size} classes</li> : null}
                {p.programs?.length ? <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{p.programs.map((k) => names.get(k) ?? k).join(", ")}</li> : null}
                {p.contract_months ? <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{p.contract_months}-month commitment</li> : null}
                {p.signup_fee_cents ? <li className="text-muted">One-time ${(p.signup_fee_cents / 100).toFixed(0)} sign-up fee</li> : null}
              </ul>
              <a href={`/intro/${slug}`} className="mt-5 h-11 inline-flex items-center justify-center rounded-xl border border-line font-semibold hover:bg-bg">Book an intro</a>
            </div>
          ))}
        </div>
      ) : <p className="text-muted">Prices are shared at your intro.</p>}
      <IntroCta slug={slug} />
    </PublicShell>
  );
}
