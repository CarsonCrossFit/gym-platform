import Link from "@/components/link";
import type { ProductInfo } from "@/lib/product";
import { fmtDate } from "@/lib/utils";

/** Shared frame for the terms and privacy pages. Shows a "draft" note until the platform owner marks them reviewed. */
export function LegalShell({ p, title, children }: { p: ProductInfo; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="bg-surface border-b border-line">
        <div className="max-w-3xl mx-auto flex items-center gap-3 px-4 h-16">
          <Link href="/software" className="font-black text-lg tracking-tight">{p.name}</Link>
          <nav className="ml-auto flex gap-1 text-sm">
            <Link href="/terms" className="px-3 h-9 inline-flex items-center rounded-lg text-muted hover:text-ink">Terms</Link>
            <Link href="/privacy" className="px-3 h-9 inline-flex items-center rounded-lg text-muted hover:text-ink">Privacy</Link>
          </nav>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 sm:py-10">
        {!p.reviewed && (
          <p className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm" data-testid="legal-draft">
            Draft: this wording hasn&apos;t been finalized yet and may change before sign-ups open.
          </p>
        )}
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight">{title}</h1>
        <p className="text-muted mt-2">Last updated {fmtDate(`${p.updated}T12:00:00Z`)}</p>
        <div className="legal mt-6 sm:mt-8 space-y-3 sm:space-y-4 text-base leading-relaxed [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-6 sm:[&_h2]:mt-8 [&_h2]:text-ink [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1 [&_a]:underline">
          {children}
        </div>
      </main>
      <footer className="max-w-3xl mx-auto px-4 pb-10 text-sm text-muted">
        © {new Date().getFullYear()} {p.legalName}{p.supportEmail ? <> · <a href={`mailto:${p.supportEmail}`} className="underline">{p.supportEmail}</a></> : null}
      </footer>
    </div>
  );
}

export function Contact({ p }: { p: ProductInfo }) {
  return p.supportEmail ? <a href={`mailto:${p.supportEmail}`}>{p.supportEmail}</a> : <>the contact details in your account</>;
}
