"use client";
import { copyText } from "@/lib/copy";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Loader2, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { savePage, type PageDraft } from "../../actions";
import { Switch } from "../../client";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);

export function PageEditor({ id, gymSlug, base, events, initial }: {
  id: string | null; gymSlug: string; base: string; events: { id: string; name: string; starts_on: string }[]; initial: PageDraft;
}) {
  const router = useRouter();
  const [d, setD] = useState<PageDraft>(initial);
  const [bullets, setBullets] = useState(initial.bullets.join("\n"));
  const [slugTouched, setSlugTouched] = useState(!!initial.slug);
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false);
  const [pending, start] = useTransition();
  const set = <K extends keyof PageDraft>(k: K, v: PageDraft[K]) => { setD((x) => ({ ...x, [k]: v })); setRes(null); };
  const url = `${base}/p/${gymSlug}/${d.slug || "your-page"}`;

  const save = () => start(async () => {
    const r = await savePage(id, { ...d, bullets: bullets.split("\n") });
    setRes(r);
    if (r.id && !id) router.replace(`/admin/marketing/pages/${r.id}`);
    router.refresh();
  });

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center gap-3 rounded-xl bg-bg border border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Page link</p>
          <p className="text-sm font-medium truncate">{url.replace(/^https?:\/\//, "")}</p>
        </div>
        {id && (
          <>
            <button type="button" className="h-11 w-11 grid place-items-center rounded-lg hover:bg-black/5" aria-label="Copy link"
              onClick={async () => { await copyText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <Check size={18} className="text-emerald-600" /> : <Copy size={18} />}
            </button>
            <a href={`${url}?preview=1`} target="_blank" className="h-11 w-11 grid place-items-center rounded-lg hover:bg-black/5" aria-label="Open page"><ExternalLink size={18} /></a>
          </>
        )}
      </div>

      <div className="flex items-center justify-between rounded-xl border border-line px-3 py-1">
        <div>
          <p className="font-medium text-sm">{d.is_active ? "Live" : "Off"}</p>
          <p className="text-xs text-muted">{d.is_active ? "Anyone with the link can sign up." : "Only staff can preview it."}</p>
        </div>
        <Switch on={d.is_active} onChange={(v) => set("is_active", v)} label="Page is live" />
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Page name" hint="For you and the lead source">
          <Input value={d.title} onChange={(e) => { set("title", e.target.value); if (!slugTouched) set("slug", slugify(e.target.value)); }} placeholder="Free Bootcamp Saturday" />
        </Field>
        <Field label="Web address" hint="Letters, numbers and dashes">
          <Input value={d.slug} onChange={(e) => { setSlugTouched(true); set("slug", slugify(e.target.value)); }} placeholder="free-bootcamp" />
        </Field>
      </div>
      <Field label="Headline"><Input value={d.headline} onChange={(e) => set("headline", e.target.value)} placeholder="Try a free bootcamp this Saturday" /></Field>
      <Field label="Short line under the headline (optional)"><Input value={d.subhead} onChange={(e) => set("subhead", e.target.value)} placeholder="45 minutes, all levels, bring a friend." /></Field>
      <Field label="What they get" hint="One per line. Shows as a checklist."><Textarea rows={3} value={bullets} onChange={(e) => { setBullets(e.target.value); setRes(null); }} placeholder={"Coached the whole time\nNo experience needed\nFree smoothie after"} /></Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Button text"><Input value={d.cta_label} onChange={(e) => set("cta_label", e.target.value)} /></Field>
        <Field label="Tag sign-ups as" hint="Use it in segments and automations"><Input value={d.tag} onChange={(e) => set("tag", e.target.value.toLowerCase())} placeholder="bootcamp" /></Field>
      </div>
      <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="sm:hidden flex w-full items-center justify-between rounded-xl border border-line px-3 min-h-12 text-sm font-medium">
        More options (photo, event, thank-you message)<ChevronDown size={16} aria-hidden className={cn("text-muted transition-transform", more && "rotate-180")} />
      </button>
      <div className={cn("space-y-4", !more && "max-sm:hidden")}>
      <Field label="More details (optional)"><Textarea rows={3} value={d.details} onChange={(e) => set("details", e.target.value)} /></Field>
      <Field label="Photo link (optional)" hint="Paste an https:// image link"><Input value={d.image_url} onChange={(e) => set("image_url", e.target.value)} placeholder="https://…" /></Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Linked event (optional)" hint="Counts guests, credits the member who invited them, and asks for a waiver">
          <Select value={d.event_id ?? ""} onChange={(e) => set("event_id", e.target.value || null)}>
            <option value="">No event</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        </Field>
        <Field label="Interested in (optional)" hint="Saved on the lead"><Input value={d.interest} onChange={(e) => set("interest", e.target.value)} placeholder="Bootcamp" /></Field>
      </div>
      <Field label="Thank-you message (optional)"><Input value={d.success_message} onChange={(e) => set("success_message", e.target.value)} placeholder="See you Saturday at 9! We'll text you a reminder." /></Field>
      <label className="flex items-center gap-3 text-sm min-h-11"><input type="checkbox" className="size-5 accent-[var(--brand)]" checked={d.ask_phone} onChange={(e) => set("ask_phone", e.target.checked)} />Ask for a phone number</label>
      </div>

      {res?.error && <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">{res.error}</p>}
      {res?.ok && <p role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-800">{res.ok}</p>}
      <div className="sticky bottom-0 -mx-5 px-5 py-3 bg-surface/95 backdrop-blur border-t border-line flex gap-2 justify-end">
        <Button size="lg" onClick={save} disabled={pending}>{pending && <Loader2 size={16} className="animate-spin" />}{id ? "Save" : "Create page"}</Button>
      </div>
    </Card>
  );
}
