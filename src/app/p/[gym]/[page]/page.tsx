import { notFound } from "next/navigation";
import { CalendarHeart, Check } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/server";
import { getContext } from "@/lib/context";
import { JoinShell } from "@/app/join/shell";
import { utmFrom, sourceFrom } from "@/lib/crm-text";
import { fmtYmd } from "@/lib/time";
import { landingData } from "./data";
import { LandingForm } from "./form";

type P = { gym: string; page: string };
type Sp = Record<string, string | undefined>;

export async function generateMetadata({ params }: { params: Promise<P> }) {
  const { gym, page } = await params;
  const d = await landingData(gym, page);
  return { title: d ? `${d.page.title} · ${d.name}` : "Sign up" };
}

export default async function LandingPage({ params, searchParams }: { params: Promise<P>; searchParams: Promise<Sp> }) {
  const [{ gym, page }, sp] = await Promise.all([params, searchParams]);
  // Staff can preview a page that's switched off.
  const ctx = sp.preview === "1" ? await getContext() : null;
  const d = await landingData(gym, page, !!ctx && ctx.role !== "member" && ctx.gymSlug === gym);
  if (!d) notFound();
  const utm = utmFrom(sp);
  let referrer: string | null = null;
  if (sp.ref) {
    const { data } = await supabaseAdmin().rpc("referrer_name", { p_gym: d.gym.id, p_code: sp.ref });
    referrer = (data as string | null) ?? null;
  }
  const source = sp.source || (Object.keys(utm).length ? sourceFrom(utm, null) : "");
  const p = d.page;
  return (
    <JoinShell name={d.name} brand={d.brand}>
      {!p.is_active && <p className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">Preview: this page is switched off, so visitors can&apos;t see it yet.</p>}
      {p.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.image_url} alt="" className="w-full aspect-[16/9] object-cover rounded-2xl mb-5 bg-zinc-100" />
      )}
      {referrer && <p className="text-sm font-semibold text-brand-strong mb-1">{referrer} invited you!</p>}
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">{p.headline}</h1>
      {p.subhead && <p className="text-muted mt-2 text-lg">{p.subhead}</p>}
      {d.event && (
        <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand-soft text-brand-strong px-3 h-9 text-sm font-semibold">
          <CalendarHeart size={16} />{fmtYmd(d.event.starts_on, { weekday: "short", month: "short", day: "numeric" })} to {fmtYmd(d.event.ends_on, { weekday: "short", month: "short", day: "numeric" })}
          {d.event.spotsLeft !== null && d.event.spotsLeft <= 15 && !d.event.closed && <span className="font-normal">· {d.event.spotsLeft} spots left</span>}
        </p>
      )}
      {p.bullets?.length > 0 && (
        <ul className="mt-5 space-y-2.5">
          {(p.bullets as string[]).map((b, i) => (
            <li key={i} className="flex gap-3 items-start"><span className="mt-0.5 size-6 shrink-0 rounded-full bg-emerald-100 text-emerald-700 grid place-items-center"><Check size={14} strokeWidth={3} /></span><span>{b}</span></li>
          ))}
        </ul>
      )}
      {p.details && <div className="mt-5 text-base leading-relaxed text-ink/90 space-y-3">{p.details.split(/\n\s*\n/).map((x: string, i: number) => <p key={i}>{x}</p>)}</div>}
      {d.event?.closed ? (
        <p className="mt-6 rounded-2xl border border-line bg-surface p-4 text-center">{d.event.spotsLeft === 0 ? "Sorry, this event is full." : "Sign-ups for this event are closed."} {d.phone ? <>Questions? Call <a className="underline" href={`tel:${d.phone}`}>{d.phone}</a>.</> : null}</p>
      ) : (
        <LandingForm gymSlug={gym} pageSlug={p.slug} cta={p.cta_label} askPhone={p.ask_phone} utm={utm} refCode={sp.ref ?? ""} source={source} gymName={d.name} />
      )}
      {(d.address || d.phone) && <p className="mt-6 text-xs text-muted text-center">{d.name}{d.address ? ` · ${d.address}` : ""}{d.phone ? ` · ${d.phone}` : ""}</p>}
    </JoinShell>
  );
}
