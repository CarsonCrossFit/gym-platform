import Link from "@/components/link";
import {
  CalendarCheck, CreditCard, Dumbbell, Trophy, Users, MessageSquareText, ShoppingBag, Clock, BarChart3, Baby, ArrowRightLeft, Smartphone, Check, ShieldCheck, Download,
} from "lucide-react";
import { getProduct } from "@/lib/product";
import { money } from "@/lib/utils";
import { featureLabel } from "@/lib/plan";

/** Plan features that aren't built yet: listed, but marked so nobody buys them expecting them today. */
const SOON = new Set(["custom_domain", "api"]);

const FEATURES = [
  { icon: CreditCard, title: "Memberships and billing", body: "Monthly plans, class packs, drop-ins, freezes and family discounts. Cards go straight into your own Stripe account, and failed payments chase themselves." },
  { icon: CalendarCheck, title: "Schedule, booking and check-in", body: "Members book from their phone. Waitlists fill on their own. A front-desk kiosk checks people in with a tap." },
  { icon: Dumbbell, title: "Workouts and the gym TV", body: "Build the day's workout from sections, publish it to the app at a set time, and put it on the TV with a board you can drag, resize and zoom." },
  { icon: Trophy, title: "Scores, PRs and challenges", body: "Leaderboards with fist bumps and comments, automatic PRs, streaks, member stats and points challenges." },
  { icon: Users, title: "Leads and follow-ups", body: "Every trial and intro lands on one board. Today's list tells staff who to call, who's slipping away and whose card failed." },
  { icon: MessageSquareText, title: "Texts and emails in your name", body: "Welcome, win-back and birthday messages run on their own, from your gym's name and your own number. Replies come back to you." },
  { icon: ShoppingBag, title: "Store and point of sale", body: "Sell shirts, drinks and supplements at the desk or in the app, with sizes, stock counts and charge-to-account." },
  { icon: Clock, title: "Staff hours and payroll", body: "Coaches clock in and out, class pay is worked out for you, and payroll exports in one click. Coaches never see your revenue." },
  { icon: BarChart3, title: "Reports that answer questions", body: "Revenue, members, retention, class fill and at-risk members, with every number clickable down to the people behind it." },
  { icon: Baby, title: "Youth programs", body: "Age groups that parents book for their kids, sibling discounts and athlete test reports parents can save as a PDF." },
  { icon: ArrowRightLeft, title: "Moving from your old software", body: "Import members, plans and history, line it all up against your old system, then move billing over without double charges." },
  { icon: Smartphone, title: "An app your members install", body: "No app store needed: members add it to their home screen and book, check in, log scores and pay from there." },
];

const FAQ = [
  { q: "Do my members have to download anything?", a: "No. The member app opens in any phone browser and can be added to the home screen in two taps." },
  { q: "Where does the money from my members go?", a: "Straight into your own Stripe account. You connect it during setup, or create one in a few minutes. We never hold your members' money." },
  { q: "Can I bring my members over from my current software?", a: "Yes. Import your members, plans and payment history from a spreadsheet export, check the numbers side by side, and pick the day billing switches over." },
  { q: "Is there a contract?", a: "No. Pay monthly or yearly, change plans whenever you like, and cancel any time. You keep access until the end of the period you've paid for." },
  { q: "Is my data mine?", a: "Yes. The owner can download everything, every member, payment, booking and score, as spreadsheets at any time, and ask us to delete it when they leave." },
  { q: "What happens if a payment for the software fails?", a: "You get emails and a grace period to fix it. Members and coaches are never affected: classes, bookings and member billing keep running." },
];

export async function ProductPage() {
  const p = await getProduct();
  const cta = p.signupsOpen
    ? { href: "/start", label: `Start your ${p.trialDays}-day free trial` }
    : p.supportEmail ? { href: `mailto:${p.supportEmail}?subject=${encodeURIComponent(`Early access to ${p.name}`)}`, label: "Ask for early access" } : null;
  return (
    <div className="min-h-dvh bg-bg" data-testid="product-page">
      <header className="bg-surface/90 backdrop-blur border-b border-line sticky top-0 z-10">
        <div className="max-w-6xl mx-auto flex items-center gap-3 px-4 h-16">
          <span className="size-9 rounded-xl bg-ink text-white grid place-items-center font-black">{p.name.slice(0, 1)}</span>
          <span className="font-black text-lg tracking-tight" data-testid="product-name">{p.name}</span>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            <a href="#features" className="hidden sm:inline-flex px-3 h-9 items-center rounded-lg text-muted hover:text-ink">Features</a>
            <a href="#pricing" className="hidden sm:inline-flex px-3 h-9 items-center rounded-lg text-muted hover:text-ink">Pricing</a>
            <Link href="/login" className="px-3 h-9 inline-flex items-center rounded-lg text-muted hover:text-ink">Sign in</Link>
            {cta && <a href={cta.href} className="ml-1 px-4 h-10 inline-flex items-center rounded-lg bg-ink text-white font-semibold">{p.signupsOpen ? "Free trial" : "Early access"}</a>}
          </nav>
        </div>
      </header>

      <main>
        <section className="max-w-6xl mx-auto px-4 pt-10 pb-8 sm:pt-24 sm:pb-12 text-center">
          <p className="text-sm font-semibold text-brand-strong">Built inside a working CrossFit gym</p>
          <h1 className="mt-3 text-4xl sm:text-6xl font-black tracking-tight max-w-3xl mx-auto">Run your whole gym from one app.</h1>
          <p className="mt-5 text-lg text-muted max-w-2xl mx-auto">Memberships, booking, check-in, workouts, leaderboards, leads, texting, store and payroll, in one place your staff can learn in an afternoon and your members actually like using.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {cta && <a href={cta.href} className="h-12 px-6 inline-flex items-center rounded-lg bg-ink text-white font-semibold" data-testid="product-cta">{cta.label}</a>}
            <a href="#pricing" className="h-12 px-6 inline-flex items-center rounded-lg border border-line bg-surface font-semibold">See pricing</a>
          </div>
          {p.signupsOpen && <p className="mt-3 text-sm text-muted">No card needed to start.</p>}
        </section>

        <section id="features" className="max-w-6xl mx-auto px-4 py-8 sm:py-12">
          <h2 className="text-3xl font-black tracking-tight text-center">Everything a gym runs on</h2>
          <p className="text-muted text-center mt-2">No add-ons to bolt together. It all shares one list of members.</p>
          <div className="mt-6 sm:mt-10 grid gap-2 sm:gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl sm:rounded-3xl border border-line bg-surface p-4 sm:p-6 max-sm:flex max-sm:gap-3">
                <f.icon className="text-brand-strong shrink-0" size={26} />
                <div>
                  <p className="font-bold sm:text-lg sm:mt-3">{f.title}</p>
                  <p className="text-muted mt-0.5 sm:mt-1.5 text-sm sm:text-base leading-relaxed">{f.body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-4 py-8 sm:py-12">
          <div className="rounded-3xl bg-ink text-white p-6 sm:p-12 grid gap-6 sm:gap-8 md:grid-cols-3">
            <div className="md:col-span-1">
              <h2 className="text-3xl font-black tracking-tight">Your gym, your accounts</h2>
              <p className="text-white/75 mt-3">You own the relationships with your members, your payments and your data.</p>
            </div>
            <ul className="md:col-span-2 grid gap-5 sm:grid-cols-3">
              <li><CreditCard size={22} /><p className="font-bold mt-2">Your own Stripe</p><p className="text-white/70 text-sm mt-1">Member payments land in your account, under your name.</p></li>
              <li><MessageSquareText size={22} /><p className="font-bold mt-2">Your own number</p><p className="text-white/70 text-sm mt-1">Texts go from your gym&apos;s number and emails from your gym&apos;s name.</p></li>
              <li><Download size={22} /><p className="font-bold mt-2">Your data</p><p className="text-white/70 text-sm mt-1">Download everything as spreadsheets whenever you want.</p></li>
            </ul>
          </div>
        </section>

        <section id="pricing" className="max-w-6xl mx-auto px-4 py-8 sm:py-12" data-testid="product-pricing">
          <h2 className="text-3xl font-black tracking-tight text-center">Simple pricing</h2>
          <p className="text-muted text-center mt-2">{p.trialDays > 0 ? `Every plan starts with a ${p.trialDays}-day free trial. ` : ""}Pay monthly or save with a yearly plan. Cancel any time.</p>
          <div className="mt-6 sm:mt-10 -mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scrollbar-none md:mx-0 md:px-0 md:grid md:gap-4 md:grid-cols-3 md:overflow-visible">
            {p.plans.map((pl) => (
              <div key={pl.key} className="rounded-3xl border border-line bg-surface p-6 flex flex-col max-md:w-[82%] max-md:shrink-0 max-md:snap-center">
                <p className="font-bold text-lg">{pl.name}</p>
                {pl.tagline && <p className="text-sm text-muted mt-1">{pl.tagline}</p>}
                <p className="mt-4"><span className="text-4xl font-black">{money(pl.price_month_cents).replace(/\.00$/, "")}</span><span className="text-muted"> / month</span></p>
                {pl.price_year_cents > 0 && <p className="text-sm text-muted mt-1">or {money(pl.price_year_cents).replace(/\.00$/, "")} a year</p>}
                <ul className="mt-5 space-y-2 text-sm flex-1">
                  <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{pl.member_limit ? `Up to ${pl.member_limit} active members` : "Unlimited members"}</li>
                  <li className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />Memberships, booking, check-in and the member app</li>
                  {pl.features.filter((f) => !SOON.has(f)).map((f) => <li key={f} className="flex gap-2"><Check size={16} className="text-brand-strong shrink-0 mt-0.5" />{featureLabel(f)}</li>)}
                </ul>
                {cta && <a href={cta.href} className="mt-6 h-11 inline-flex items-center justify-center rounded-lg border border-line font-medium hover:bg-bg">{p.signupsOpen ? "Start free trial" : "Ask for early access"}</a>}
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-3xl mx-auto px-4 py-8 sm:py-12">
          <h2 className="text-3xl font-black tracking-tight text-center">Questions</h2>
          <div className="mt-8 divide-y divide-line rounded-3xl border border-line bg-surface">
            {FAQ.map((f) => (
              <details key={f.q} className="group p-5">
                <summary className="font-semibold cursor-pointer list-none flex justify-between gap-4">{f.q}<span className="text-muted group-open:rotate-45 transition-transform">+</span></summary>
                <p className="text-muted mt-2">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {cta && (
          <section className="max-w-6xl mx-auto px-4 pb-16 text-center">
            <ShieldCheck className="mx-auto text-brand-strong" size={30} />
            <p className="text-2xl font-black mt-3">Try it with your own gym.</p>
            <a href={cta.href} className="mt-5 h-12 px-6 inline-flex items-center rounded-lg bg-ink text-white font-semibold">{cta.label}</a>
          </section>
        )}
      </main>

      <footer className="border-t border-line">
        <div className="max-w-6xl mx-auto px-4 py-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
          <span>© {new Date().getFullYear()} {p.name}</span>
          <Link href="/terms" className="hover:text-ink">Terms</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          <Link href="/login" className="hover:text-ink">Sign in</Link>
          {p.supportEmail && <a href={`mailto:${p.supportEmail}`} className="hover:text-ink">{p.supportEmail}</a>}
        </div>
      </footer>
    </div>
  );
}
