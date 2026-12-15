import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { introData } from "@/app/intro/[slug]/data";
import { TEST_SOURCE } from "./test-source";
import { EmbeddedIntro, ContactForm, RemoveTestLeads, TestLeadList } from "./sample-site";

export const metadata = { title: "Practice website", robots: { index: false, follow: false } };

/**
 * A pretend gym website for trying the lead forms end to end: the real "Book an intro" embed code
 * (exactly what a gym pastes into WordPress / Wix / Squarespace) and a contact form that comes in
 * through the lead webhook, like a Zapier or Facebook lead-ad form would. Leads are marked "Test website".
 */
export default async function TryPage() {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const [d, { data: leads }] = await Promise.all([
    introData(ctx.gymSlug),
    supabase.from("leads").select("id, stage, source, created_at, people!leads_person_id_fkey(first_name, last_name)")
      .eq("gym_id", ctx.gymId).like("source", `${TEST_SOURCE}%`).order("created_at", { ascending: false }).limit(20),
  ]);
  const accent = ctx.settings.brand?.accent_color || "#e4572e";
  const name = ctx.gymName;
  const snippet = `<div id="intro-form"></div>\n<script src="${siteUrl()}/embed.js" data-gym="${ctx.gymSlug}" data-target="intro-form" async></script>`;
  const rows = (leads ?? []).map((l) => {
    const p = l.people as unknown as { first_name: string; last_name: string } | null;
    return { id: l.id, stage: l.stage as string, source: l.source as string, at: l.created_at as string, name: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || "Someone" };
  });

  return (
    <div className="min-h-dvh bg-white text-zinc-900">
      {/* practice banner: not part of the pretend site */}
      <div className="sticky top-0 z-20 border-b border-amber-300 bg-amber-50 text-amber-950" data-testid="practice-banner">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm">
          <p className="w-full min-w-0 sm:w-auto sm:flex-1"><b>Practice website.</b> Fill in the forms below like a visitor would. Each one lands in your real pipeline, marked &ldquo;{TEST_SOURCE}&rdquo;.</p>
          <Link href="/admin/leads" target="_blank" className="inline-flex min-h-11 items-center rounded-lg bg-amber-900 px-3 font-medium text-white sm:min-h-9">Open the pipeline</Link>
          <RemoveTestLeads count={rows.length} />
          <Link href="/admin/leads?tab=settings" className="inline-flex min-h-11 items-center underline sm:min-h-9">Back to the app</Link>
        </div>
      </div>

      {/* the pretend gym website */}
      <header className="border-b border-zinc-200">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex min-w-0 items-center gap-2 font-bold text-lg">
            {ctx.settings.brand?.logo_url
              // eslint-disable-next-line @next/next/no-img-element -- the gym's own uploaded logo
              ? <img src={ctx.settings.brand.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
              : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm text-white" style={{ background: accent }}>{name.slice(0, 1)}</span>}
            <span className="truncate">{name}</span>
          </div>
          <nav className="hidden gap-5 text-sm text-zinc-600 sm:flex" aria-label="Sample site menu">
            <span>Classes</span><span>Coaches</span><span>Pricing</span><a href="#contact" className="hover:underline">Contact</a>
          </nav>
          <a href="#intro" className="shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-white" style={{ background: accent }}>Book a free intro</a>
        </div>
      </header>

      <section className="px-4 py-14 text-center" style={{ background: `linear-gradient(180deg, ${accent}14, transparent)` }}>
        <p className="text-sm font-semibold uppercase tracking-wide" style={{ color: accent }}>Sample website</p>
        <h1 className="mx-auto mt-2 max-w-2xl text-4xl font-black leading-tight sm:text-5xl">Get stronger with coaches who know your name</h1>
        <p className="mx-auto mt-3 max-w-xl text-zinc-600">Pretend this is your gym&apos;s home page. Scroll down to try the two kinds of forms people fill in.</p>
      </section>

      <main className="mx-auto grid max-w-5xl gap-10 px-4 pb-16 lg:grid-cols-[1fr_380px]">
        <section id="intro" className="scroll-mt-20">
          <h2 className="text-2xl font-bold">1. Book your free intro</h2>
          <p className="mt-1 text-sm text-zinc-600">This is your real intro form, added with the same code you&apos;d paste into your website. Picking a time books a real intro on your calendar (Remove test leads cancels it). &ldquo;None of these work&rdquo; just adds the lead.</p>
          <div className="mt-4 rounded-2xl border border-zinc-200 p-2 sm:p-4" data-testid="sample-intro">
            <EmbeddedIntro slug={ctx.gymSlug} />
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-zinc-600 min-h-11 flex items-center">The code this page uses</summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-zinc-950 p-3 text-xs text-zinc-100">{snippet}</pre>
            <p className="mt-1 text-xs text-zinc-500">The same code is on Leads &gt; Settings, ready to copy into your real site.</p>
          </details>
        </section>

        <aside className="space-y-8">
          <section id="contact" className="scroll-mt-20">
            <h2 className="text-2xl font-bold">2. Send us a message</h2>
            <p className="mt-1 text-sm text-zinc-600">Like a contact form on Wix or WordPress, or a Facebook lead ad, connected with Zapier. It comes in through your lead link.</p>
            <div className="mt-4 rounded-2xl border border-zinc-200 p-4"><ContactForm interests={d?.interests ?? []} accent={accent} /></div>
          </section>
          <section className="rounded-2xl bg-zinc-50 p-4 text-sm" data-testid="test-tips">
            <h3 className="font-semibold">Tips</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-zinc-600">
              <li>Use a name and email that aren&apos;t already in the app. Your own email matches your member profile, so it won&apos;t show as a new lead. Gmail trick: <i>yourname+test1@gmail.com</i> still reaches your inbox.</li>
              <li>Tick the texts box with your own phone to get the welcome text (once texting is connected).</li>
              <li>Watch it arrive: keep the pipeline open in another tab.</li>
            </ul>
          </section>
          <TestLeadList rows={rows} />
        </aside>
      </main>
    </div>
  );
}
