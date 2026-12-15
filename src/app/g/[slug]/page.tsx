import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { publicOffer, publicSchedule } from "@/lib/public-gym";
import { getContext, homeFor } from "@/lib/context";
import { fmtTime } from "@/lib/time";
import { PublicShell, IntroCta } from "./shell";
import { CalendarDays, Tag, LayoutGrid, LogIn, ChevronRight } from "lucide-react";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const o = await publicOffer((await params).slug);
  return { title: o ? o.gym.name : "Gym" };
}

/** A gym's home page: what "/" shows on the gym's own web address. Members who are signed in go straight to their app. */
export default async function GymHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const o = await publicOffer(slug);
  if (!o) notFound();
  const ctx = await getContext();
  if (ctx && ctx.gymSlug === slug) redirect(homeFor(ctx.role));
  const sched = await publicSchedule(slug, null, 1);
  const today = (sched?.sessions ?? []).filter((s) => new Date(s.ends_at) > new Date()).slice(0, 6);
  const tz = sched?.gym.tz ?? "America/Los_Angeles";
  const tiles = [
    { href: `/g/${slug}/programs`, icon: LayoutGrid, label: "Programs", sub: "What we offer" },
    { href: `/g/${slug}/pricing`, icon: Tag, label: "Pricing", sub: "Memberships and packs" },
    { href: "/login", icon: LogIn, label: "Member sign in", sub: "Book classes, see workouts" },
  ];
  return (
    <PublicShell o={o} active="home">
      <section>
        <h1 className="text-4xl font-black tracking-tight">{o.gym.name}</h1>
        {o.gym.address && <p className="mt-2 text-muted">{o.gym.address}{o.gym.city ? `, ${o.gym.city}` : ""}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={`/intro/${slug}`} className="h-12 px-6 inline-flex items-center justify-center rounded-lg bg-brand text-brand-fg font-medium">Book a free intro</Link>
          <Link href="/login" className="h-12 px-6 inline-flex items-center justify-center rounded-lg border border-line bg-surface font-medium">Member sign in</Link>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-3" aria-label="More">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4">
            <t.icon size={20} className="text-brand-strong" aria-hidden />
            <span className="flex-1"><span className="block font-semibold">{t.label}</span><span className="block text-sm text-muted">{t.sub}</span></span>
            <ChevronRight size={18} className="text-muted" aria-hidden />
          </Link>
        ))}
      </section>
      {today.length > 0 && (
        <section>
          <h2 className="flex items-center gap-2 text-xl font-semibold"><CalendarDays size={20} aria-hidden />Classes today</h2>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {today.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-20 font-semibold tabular-nums">{fmtTime(s.starts_at, tz)}</span>
                <span className="flex-1 min-w-0"><span className="block font-medium truncate">{s.name}</span>{s.coach && <span className="block text-sm text-muted truncate">{s.coach}</span>}</span>
                <span className="text-sm text-muted">{s.spots_left > 0 ? `${s.spots_left} open` : "Full"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <IntroCta slug={slug} />
    </PublicShell>
  );
}
