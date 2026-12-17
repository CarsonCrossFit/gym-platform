import Link from "@/components/link";
import { ThemeStyle, Logo } from "@/components/theme";
import type { PubOffer } from "@/lib/public-gym";
import { cn } from "@/lib/utils";

/** Public gym pages (pricing, programs): simple header, and "Book an intro" everywhere. */
export function PublicShell({ o, active, children }: { o: PubOffer; active: "home" | "pricing" | "programs" | "legal"; children: React.ReactNode }) {
  const slug = o.gym.slug;
  return (
    <div className="min-h-dvh bg-bg">
      <ThemeStyle accent={o.gym.accent} />
      <header className="bg-surface border-b border-line">
        <div className="max-w-4xl mx-auto flex items-center gap-3 px-4 h-16">
          <Logo name={o.gym.name} logo={o.gym.logo} size={34} />
          <span className="hidden sm:block font-semibold truncate min-w-0">{o.gym.name}</span>
          <nav aria-label="Gym pages" className="ml-auto flex items-center gap-0.5 sm:gap-1 text-sm">
            <Link href={`/g/${slug}/programs`} className={cn("px-2 sm:px-3 h-11 inline-flex items-center rounded-lg", active === "programs" ? "font-semibold text-ink" : "text-muted")}>Programs</Link>
            <Link href={`/g/${slug}/pricing`} className={cn("px-2 sm:px-3 h-11 inline-flex items-center rounded-lg", active === "pricing" ? "font-semibold text-ink" : "text-muted")}>Pricing</Link>
            <Link href={`/intro/${slug}`} className="ml-1 px-3 sm:px-4 h-11 sm:h-10 inline-flex items-center whitespace-nowrap rounded-lg bg-brand text-brand-fg font-medium">Book an intro</Link>
          </nav>
        </div>
      </header>
      <main className="max-w-4xl mx-auto px-4 py-8 space-y-8">{children}</main>
      <footer className="max-w-4xl mx-auto px-4 pb-10 text-sm text-muted space-y-1">
        <p>{o.gym.name}{o.gym.address ? ` · ${o.gym.address}${o.gym.city ? `, ${o.gym.city}` : ""}` : ""}{o.gym.phone ? ` · ${o.gym.phone}` : ""}</p>
        <p><Link href={`/g/${slug}/privacy`} className="underline">Privacy policy</Link> · <Link href={`/g/${slug}/texts`} className="underline">Text message terms</Link></p>
      </footer>
    </div>
  );
}

export function IntroCta({ slug }: { slug: string }) {
  return (
    <div className="rounded-xl bg-ink text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-4">
      <div className="flex-1">
        <p className="text-2xl font-semibold">Not sure where to start?</p>
        <p className="text-white/75 mt-1">Book a free intro. Meet a coach, try a short workout, and we&apos;ll help you pick the right plan.</p>
      </div>
      <Link href={`/intro/${slug}`} className="h-12 px-6 inline-flex items-center justify-center rounded-lg bg-brand text-brand-fg font-medium">Book an intro</Link>
    </div>
  );
}
