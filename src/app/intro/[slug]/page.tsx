import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { ThemeStyle } from "@/components/theme";
import { JoinShell } from "@/app/join/shell";
import { utmFrom, sourceFrom } from "@/lib/crm-text";
import { introData } from "./data";
import { IntroForm } from "./form";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await introData(slug);
  return { title: d ? `Book a free intro · ${d.name}` : "Book an intro" };
}

type Sp = Record<string, string | undefined>;

export default async function IntroPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Sp> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = await introData(slug);
  if (!d) notFound();
  const embed = sp.embed === "1";
  const utm = utmFrom(sp);
  let referrer: string | null = null;
  if (sp.ref) {
    const { data } = await supabaseAdmin().rpc("referrer_name", { p_gym: d.gym.id, p_code: sp.ref });
    referrer = (data as string | null) ?? null;
  }
  const source = sp.source || (referrer ? "Referral" : sourceFrom(utm, null));
  const form = (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Book your free intro</h1>
      <p className="text-muted mt-1">
        {referrer ? <><b className="text-ink">{referrer}</b> invited you! </> : null}
        Meet a coach, move a little and talk about your goals. About {d.minutes} minutes. No experience needed.
      </p>
      <IntroForm slug={slug} tz={d.tz} days={d.days} interests={d.interests} utm={utm} refCode={sp.ref ?? ""} source={source} embed={embed} gymName={d.name} />
      {(d.address || d.phone) && <p className="mt-6 text-xs text-muted text-center">{d.name}{d.address ? ` · ${d.address}` : ""}{d.phone ? ` · ${d.phone}` : ""}</p>}
    </>
  );
  if (embed) {
    return (
      <div className="bg-transparent p-1" data-embed-root>
        <ThemeStyle accent={d.brand.accent_color} />
        {form}
      </div>
    );
  }
  return <JoinShell name={d.name} brand={d.brand}>{form}</JoinShell>;
}
