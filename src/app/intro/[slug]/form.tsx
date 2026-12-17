"use client";
import { SmsConsentText } from "@/components/sms-consent";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { Input, Textarea, Field } from "@/components/ui";
import { fmtTime, fmtYmd } from "@/lib/time";
import { BEST_TIMES } from "@/lib/crm-text";
import { cn } from "@/lib/utils";
import { submitIntro, type IntroState } from "./actions";
import type { IntroDay } from "./data";

export function IntroForm({ slug, tz, days, interests, utm, refCode, source, embed, gymName }: {
  slug: string; tz: string; days: IntroDay[]; interests: string[]; utm: Record<string, string>; refCode: string; source: string; embed: boolean; gymName: string;
}) {
  // pick as many as fit; "Not sure yet" stands on its own
  const [picked, setPicked] = useState<string[]>([]);
  const NOT_SURE = "Not sure yet";
  const toggle = (x: string) => setPicked((cur) => cur.includes(x) ? cur.filter((y) => y !== x) : x === NOT_SURE ? [NOT_SURE] : [...cur.filter((y) => y !== NOT_SURE), x]);
  const [best, setBest] = useState("");
  const [day, setDay] = useState(days[0]?.ymd ?? "");
  const [slot, setSlot] = useState<{ at: string; resource: string } | null>(null);
  const [state, action, pending] = useActionState<IntroState, FormData>(async (prev, fd) => {
    const r = await submitIntro(slug, prev, fd);
    if (r?.slotTaken) setSlot(null);
    return r;
  }, null);
  const [noTime, setNoTime] = useState(days.length === 0);
  const ref = useRef<HTMLFormElement>(null);
  const slots = useMemo(() => days.find((d) => d.ymd === day)?.slots ?? [], [days, day]);

  // Embedded on the gym's website: tell the page how tall we are.
  useEffect(() => {
    if (!embed) return;
    const post = () => window.parent?.postMessage({ type: "gymos-intro-height", height: document.documentElement.scrollHeight }, "*");
    post();
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, [embed]);

  const chip = (on: boolean) => cn("inline-flex items-center gap-1.5 h-11 px-4 rounded-full border text-sm font-medium transition active:scale-95", on ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-surface");
  return (
    <form ref={ref} action={action} className="mt-5 space-y-5">
      <input type="hidden" name="utm" value={JSON.stringify(utm)} />
      <input type="hidden" name="ref" value={refCode} />
      <input type="hidden" name="source" value={source} />
      <input type="hidden" name="embed" value={embed ? "1" : ""} />
      <input type="hidden" name="interest" value={picked.join(", ")} />
      <input type="hidden" name="best_time" value={best} />
      <input type="hidden" name="intro_at" value={noTime ? "" : slot?.at ?? ""} />
      <input type="hidden" name="intro_resource" value={noTime ? "" : slot?.resource ?? ""} />
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>

      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name"><Input name="first_name" autoComplete="given-name" required aria-invalid={state?.field === "first_name"} /></Field>
          <Field label="Last name"><Input name="last_name" autoComplete="family-name" /></Field>
        </div>
        <Field label="Mobile phone"><Input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(310) 555-0123" aria-invalid={state?.field === "phone"} /></Field>
        <Field label="Email"><Input name="email" type="email" inputMode="email" autoComplete="email" aria-invalid={state?.field === "email"} /></Field>
      </section>

      {interests.length > 0 && (
        <section>
          <p className="text-sm font-medium">What are you interested in?</p>
          <p className="text-xs text-muted mb-2">Pick as many as you like.</p>
          <div className="flex flex-wrap gap-2" data-testid="intro-interests">
            {[...interests, NOT_SURE].map((x) => (
              <button type="button" key={x} aria-pressed={picked.includes(x)} onClick={() => toggle(x)} className={chip(picked.includes(x))}>
                {picked.includes(x) && <Check size={14} aria-hidden />}{x}
              </button>
            ))}
          </div>
        </section>
      )}

      <Field label="Your main goal (optional)"><Textarea name="goal" rows={2} placeholder="e.g. get stronger, lose 15 lb, train for a race" /></Field>

      <section>
        <p className="text-sm font-medium mb-2">Pick a time for your intro</p>
        {days.length > 0 && !noTime && (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 snap-x">
              {days.map((d) => (
                <button type="button" key={d.ymd} onClick={() => { setDay(d.ymd); setSlot(null); }} aria-pressed={day === d.ymd}
                  className={cn("shrink-0 snap-start w-16 h-16 rounded-lg border flex flex-col items-center justify-center", day === d.ymd ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface")}>
                  <span className="text-xs font-medium">{fmtYmd(d.ymd, { weekday: "short" })}</span>
                  <span className="text-lg font-semibold leading-tight">{fmtYmd(d.ymd, { day: "numeric" })}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {slots.map((s) => (
                <button type="button" key={s.at} onClick={() => setSlot(s)} aria-pressed={slot?.at === s.at}
                  className={cn("h-12 rounded-lg border text-sm font-semibold tabular-nums transition active:scale-95", slot?.at === s.at ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface")}>
                  {fmtTime(s.at, tz)}
                </button>
              ))}
            </div>
          </>
        )}
        {noTime ? (
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-sm">{days.length ? "No problem. We'll reach out to find a time." : "We'll reach out to find a time that works."} When&apos;s best to reach you?</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {BEST_TIMES.map((x) => <button type="button" key={x} aria-pressed={best === x} onClick={() => setBest(best === x ? "" : x)} className={chip(best === x)}>{x}</button>)}
            </div>
            {days.length > 0 && <button type="button" className="mt-3 text-sm underline text-muted" onClick={() => setNoTime(false)}>Pick a time instead</button>}
          </div>
        ) : (
          <button type="button" className="mt-3 text-sm underline text-muted" onClick={() => { setNoTime(true); setSlot(null); }}>None of these work? Have us reach out</button>
        )}
      </section>

      <section className="space-y-3 text-sm">
        <label className="flex gap-3 items-start">
          <input type="checkbox" name="sms_opt_in" defaultChecked={false} className="mt-0.5 size-5 accent-[var(--brand)]" />
          <span><SmsConsentText gymName={gymName} slug={slug} what="about my intro and class times" /></span>
        </label>
        <label className="flex gap-3 items-start">
          <input type="checkbox" name="email_opt_in" className="mt-0.5 size-5 accent-[var(--brand)]" />
          <span>Email me news and offers from {gymName}. Unsubscribe any time.</span>
        </label>
      </section>

      {state?.error && <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">{state.error}</p>}

      <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-bg/95 backdrop-blur pb-safe">
        <button type="submit" disabled={pending || (!noTime && !slot)}
          className="w-full h-13 min-h-12 rounded-lg bg-brand text-brand-fg font-semibold text-[16px] disabled:opacity-50 flex items-center justify-center gap-2 transition">
          {pending && <Loader2 size={18} className="animate-spin" />}
          {noTime ? "Send" : slot ? `Book ${fmtYmd(day, { weekday: "short" })} at ${fmtTime(slot.at, tz)}` : "Pick a time above"}
        </button>
      </div>
    </form>
  );
}
