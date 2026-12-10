import { notFound } from "next/navigation";
import { CalendarPlus, CheckCircle2 } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/server";
import { JoinShell } from "@/app/join/shell";
import { ThemeStyle } from "@/components/theme";
import { EmbedHeight } from "@/components/embed-height";
import { fmtDay, fmtTime, icsEvent } from "@/lib/time";
import { introData } from "../data";

export const metadata = { title: "You're booked" };

export default async function IntroDone({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const d = await introData(slug);
  if (!d) notFound();
  let appt: { starts_at: string; ends_at: string } | null = null;
  if (sp.a && /^[0-9a-f-]{36}$/i.test(sp.a)) {
    const { data } = await supabaseAdmin().from("appointments").select("starts_at, ends_at, gym_id").eq("id", sp.a).maybeSingle();
    if (data && data.gym_id === d.gym.id) appt = data;
  }
  const name = (sp.n ?? "").slice(0, 40);
  const ics = appt ? `data:text/calendar;charset=utf-8,${encodeURIComponent(icsEvent({ uid: `${sp.a}@gymos`, title: `Intro at ${d.name}`, start: new Date(appt.starts_at), end: new Date(appt.ends_at), location: d.address || d.name }))}` : null;
  const body = (
    <div className="text-center py-6">
      <CheckCircle2 size={56} className="mx-auto text-brand-strong" />
      <h1 className="text-2xl font-bold tracking-tight mt-4">{appt ? `You're booked${name ? `, ${name}` : ""}!` : `Thanks${name ? `, ${name}` : ""}!`}</h1>
      {appt ? (
        <>
          <p className="mt-2 text-lg"><b>{fmtDay(appt.starts_at, d.tz)}</b> at <b>{fmtTime(appt.starts_at, d.tz)}</b></p>
          {d.address && <p className="text-muted mt-1">{d.address}</p>}
          <p className="text-muted mt-4 max-w-sm mx-auto">Wear comfy clothes and bring water. A coach will meet you at the front desk. We&apos;ll send you a reminder.</p>
          {ics && <a href={ics} download="intro.ics" className="mt-6 inline-flex items-center gap-2 h-12 px-5 rounded-lg border border-line bg-surface font-semibold"><CalendarPlus size={18} />Add to calendar</a>}
        </>
      ) : sp.m ? (
        <p className="text-muted mt-2 max-w-sm mx-auto">Looks like you&apos;re already a member. We passed your note to the front desk.</p>
      ) : (
        <p className="text-muted mt-2 max-w-sm mx-auto">We got your details and will reach out shortly to find a time for your free intro.</p>
      )}
    </div>
  );
  if (sp.embed === "1") return <div className="p-1"><ThemeStyle accent={d.brand.accent_color} /><EmbedHeight />{body}</div>;
  return <JoinShell name={d.name} brand={d.brand}>{body}</JoinShell>;
}
