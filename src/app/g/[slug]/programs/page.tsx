import { notFound } from "next/navigation";
import { publicOffer } from "@/lib/public-gym";
import { PublicShell, IntroCta } from "../shell";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const o = await publicOffer((await params).slug);
  return { title: o ? `Programs · ${o.gym.name}` : "Programs" };
}

// Default blurbs; a program's own description (Settings > Programs) wins.
const BLURB: Record<string, string> = {
  crossfit: "Coached group classes that build strength, fitness and confidence. Every workout scales to you.",
  oly: "Learn the snatch and clean & jerk with focused coaching and a real progression.",
  bootcamp: "High-energy conditioning, no barbell experience needed.",
  youth: "Speed, strength and athletic skills for kids and teens, in age groups 7–11, 12–14 and 15–18.",
  foundations: "Four small-group sessions that teach the core movements before you join classes.",
  open_gym: "Train on your own with the gym's equipment.",
  pt: "One-on-one coaching built around your goals.",
  nutrition: "Simple, sustainable nutrition coaching.",
  recovery: "Sauna, compression boots and recovery tools.",
};

export default async function ProgramsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const o = await publicOffer(slug);
  if (!o) notFound();
  return (
    <PublicShell o={o} active="programs">
      <div>
        <h1 className="text-4xl font-black tracking-tight">Programs</h1>
        <p className="text-muted mt-2 text-lg">Something for every level. Not sure which fits? A coach will help at your free intro.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {o.programs.map((p) => (
          <div key={p.key} className="rounded-3xl border border-line bg-surface p-6">
            <div className="flex items-center gap-2">
              <p className="font-bold text-xl flex-1">{p.name}</p>
              {p.coming_soon && <span className="rounded-full bg-violet-50 text-violet-700 text-xs font-semibold px-2.5 py-1">Coming soon</span>}
            </div>
            <p className="text-muted mt-2">{p.blurb || p.description || BLURB[p.key] || ""}</p>
          </div>
        ))}
      </div>
      <IntroCta slug={slug} />
    </PublicShell>
  );
}
