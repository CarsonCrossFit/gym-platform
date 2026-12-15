"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { ask } from "@/components/confirm";
import { toast } from "@/components/toast";
import { TEST_SOURCE } from "./test-source";
import { sendTestContact, clearTestLeads } from "./actions";

const STAGE: Record<string, string> = {
  new: "New lead", contacted: "Contacted", intro_booked: "Intro booked", intro_showed: "Showed", offer_made: "Offer made", no_show: "No-show", won: "Joined", lost: "Lost",
};

/**
 * Adds the "Book an intro" form the same way a gym's website does: a div plus the embed.js script tag.
 * The page address carries source=Test website, which embed.js passes on to the form.
 */
export function EmbeddedIntro({ slug }: { slug: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || el.childElementCount) return;
    const url = new URL(location.href);
    if (!url.searchParams.get("source")) { url.searchParams.set("source", TEST_SOURCE); history.replaceState(history.state, "", url); }
    const target = document.createElement("div");
    target.id = "intro-form";
    const s = document.createElement("script");
    s.src = "/embed.js"; s.async = true;
    s.setAttribute("data-gym", slug); s.setAttribute("data-target", "intro-form");
    el.append(target, s);
  }, [slug]);
  return <div ref={box} data-testid="embed-box" />;
}

type R = { error?: string; ok?: string; leadId?: string } | null;
export function ContactForm({ interests, accent }: { interests: string[]; accent: string }) {
  const [state, action, pending] = useActionState(sendTestContact, null);
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [shown, setShown] = useState<R>(null);
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => { setShown(state); if (state.ok) { form.current?.reset(); router.refresh(); } }, 0);
    return () => clearTimeout(t);
  }, [state, router]);
  const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 h-11 text-base focus:outline-none focus:ring-2 focus:ring-zinc-400";
  return (
    <form ref={form} action={action} className="space-y-3" data-testid="sample-contact">
      <div className="grid grid-cols-2 gap-2">
        <input name="first_name" placeholder="First name" aria-label="First name" className={field} required />
        <input name="last_name" placeholder="Last name" aria-label="Last name" className={field} />
      </div>
      <input name="email" type="email" placeholder="Email" aria-label="Email" className={field} autoCapitalize="off" spellCheck={false} />
      <input name="phone" type="tel" placeholder="Phone" aria-label="Phone" className={field} />
      {interests.length > 0 && (
        <select name="interest" aria-label="Interested in" className={field} defaultValue="">
          <option value="">Interested in…</option>
          {interests.map((i) => <option key={i}>{i}</option>)}
        </select>
      )}
      <textarea name="message" placeholder="Your message (optional)" aria-label="Message" rows={3} className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-zinc-400" />
      <label className="flex items-start gap-2 text-sm text-zinc-600"><input type="checkbox" name="sms_opt_in" className="mt-1" /> Text and email me about classes and offers</label>
      <button type="submit" disabled={pending} className="w-full rounded-full h-12 font-semibold text-white disabled:opacity-60" style={{ background: accent }}>{pending ? "Sending…" : "Send"}</button>
      {shown?.error && <p className="text-sm text-red-700" role="alert">{shown.error}</p>}
      {shown?.ok && (
        <p className="text-sm text-green-800" role="status">
          {shown.ok}{shown.leadId && <> <Link href={`/admin/leads/${shown.leadId}`} target="_blank" className="underline">Open the lead</Link></>}
        </p>
      )}
    </form>
  );
}

export function RemoveTestLeads({ count }: { count: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!count) return null;
  const go = async () => {
    const ok = await ask({ title: "Remove the test leads?", body: `Takes every lead that came from this practice website out of your pipeline and cancels any test intros they booked. Real leads aren't touched.`, confirm: "Remove test leads", danger: true });
    if (!ok) return;
    start(async () => {
      const r = await clearTestLeads();
      toast(r.error ?? r.ok ?? "Done", { tone: r.error ? "error" : "ok" });
      router.refresh();
    });
  };
  return (
    <button type="button" onClick={go} disabled={pending} data-testid="remove-test-leads"
      className="inline-flex min-h-11 items-center rounded-lg border border-amber-900/40 px-3 font-medium disabled:opacity-60 sm:min-h-9">
      {pending ? "Removing…" : `Remove test leads (${count}${count >= 20 ? "+" : ""})`}
    </button>
  );
}

/** The newest test leads, refreshed every few seconds while this page is open, so you can see them arrive. */
export function TestLeadList({ rows }: { rows: { id: string; name: string; stage: string; source: string; at: string }[] }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => { if (document.visibilityState === "visible" && ++n <= 120) router.refresh(); }, 5000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <section data-testid="test-leads">
      <h3 className="font-semibold">Test leads in your pipeline</h3>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-zinc-200 rounded-xl border border-zinc-200">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/leads/${r.id}`} target="_blank" className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-zinc-50">
                <span className="min-w-0 truncate"><b>{r.name}</b> <span className="text-zinc-500">· {r.source.replace(TEST_SOURCE, "").replace(/[()]/g, "").trim() || "intro form"}</span></span>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium">{STAGE[r.stage] ?? r.stage}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-zinc-500">None yet. Fill in a form and it shows up here within a few seconds.</p>}
    </section>
  );
}
