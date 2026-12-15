"use client";
import { askText } from "@/components/confirm";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Megaphone, Trash2, Users2 } from "lucide-react";
import { Button, Card, CardHeader, Field, Input, Select, Avatar, RiskDot } from "@/components/ui";
import { cn } from "@/lib/utils";
import { STATUS_OPTIONS, MONTHS, cleanFilter, describeFilter, type SegmentFilter } from "@/lib/comms-text";
import { previewSegment, saveSegment, deleteSegment, newCampaign } from "../../actions";

type Opt = { key: string; name: string };

function Chips({ options, value, onChange, label }: { options: { key: string; label: string }[]; value: string[] | undefined; onChange: (v: string[]) => void; label: string }) {
  const v = value ?? [];
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = v.includes(o.key);
        return (
          <button key={o.key} type="button" aria-pressed={on} onClick={() => onChange(on ? v.filter((x) => x !== o.key) : [...v, o.key])}
            className={cn("min-h-9 px-3 rounded-full border text-sm font-medium", on ? "border-brand bg-brand-soft text-brand-strong" : "border-line text-muted hover:text-ink")}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const num = (v: string) => (v === "" ? undefined : Math.max(0, Number(v)));
const tri = (v: string) => (v === "" ? undefined : v === "yes");

export function SegmentEditor({ id, name: n0, filter: f0, plans, stages, sources, tags, programs }: {
  id: string | null; name: string; filter: SegmentFilter; plans: { id: string; name: string }[]; stages: Opt[]; sources: string[]; tags: string[]; programs: Opt[];
}) {
  const router = useRouter();
  const [name, setName] = useState(n0);
  const [f, setF] = useState<SegmentFilter>(f0);
  const [preview, setPreview] = useState<{ total: number; reachable: number | null; sample: { id: string; first_name: string; last_name: string; risk: string }[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const set = <K extends keyof SegmentFilter>(k: K, v: SegmentFilter[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setLoading(true);
      const r = await previewSegment(f, "sms");
      setPreview(r); setLoading(false);
    }, 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [f]);

  const save = (then?: (id: string) => void) => start(async () => {
    const r = await saveSegment(id, name, f);
    setRes(r);
    if (r.id && then) then(r.id);
    else if (r.id && !id) router.replace(`/admin/marketing/segments/${r.id}`);
    router.refresh();
  });

  return (
    <div className="grid lg:grid-cols-[1fr_320px] 2xl:grid-cols-[1fr_400px] gap-4 items-start">
      <Card>
        <div className="p-5 space-y-5">
          <Field label="Segment name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Active members who haven't visited in 10 days" /></Field>
          <Field label="Status"><Chips label="Status" options={STATUS_OPTIONS} value={f.status} onChange={(v) => set("status", v)} /></Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Haven't visited in (days)" hint="Leave blank for any"><Input inputMode="numeric" type="number" min={0} value={f.no_visit_days ?? ""} onChange={(e) => set("no_visit_days", num(e.target.value))} placeholder="e.g. 10" /></Field>
            <Field label="Visited in the last (days)"><Input inputMode="numeric" type="number" min={0} value={f.visited_within_days ?? ""} onChange={(e) => set("visited_within_days", num(e.target.value))} /></Field>
            <Field label="Joined in the last (days)"><Input inputMode="numeric" type="number" min={0} value={f.joined_within_days ?? ""} onChange={(e) => set("joined_within_days", num(e.target.value))} /></Field>
            <Field label="Joined more than … days ago"><Input inputMode="numeric" type="number" min={0} value={f.joined_before_days ?? ""} onChange={(e) => set("joined_before_days", num(e.target.value))} /></Field>
          </div>
          <Field label="Risk"><Chips label="Risk" options={[{ key: "green", label: "Green" }, { key: "yellow", label: "Yellow" }, { key: "red", label: "Red" }]} value={f.risk} onChange={(v) => set("risk", v)} /></Field>
          {plans.length > 0 && <Field label="Plan"><Chips label="Plan" options={plans.map((p) => ({ key: p.id, label: p.name }))} value={f.plan_ids} onChange={(v) => set("plan_ids", v)} /></Field>}
          <div className="grid sm:grid-cols-2 gap-4">
            {programs.length > 0 && (
              <Field label="Program">
                <Select value={f.program ?? ""} onChange={(e) => set("program", e.target.value || undefined)}>
                  <option value="">Any</option>{programs.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Birthday month">
              <Select value={f.birthday_month ?? ""} onChange={(e) => set("birthday_month", e.target.value ? Number(e.target.value) : undefined)}>
                <option value="">Any</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </Select>
            </Field>
            <Field label="Kids in household">
              <Select value={f.has_kids === undefined ? "" : f.has_kids ? "yes" : "no"} onChange={(e) => set("has_kids", tri(e.target.value))}>
                <option value="">Either</option><option value="yes">Has kids</option><option value="no">No kids</option>
              </Select>
            </Field>
            <Field label="Has a phone number">
              <Select value={f.has_phone === undefined ? "" : f.has_phone ? "yes" : "no"} onChange={(e) => set("has_phone", tri(e.target.value))}>
                <option value="">Either</option><option value="yes">Yes</option><option value="no">No</option>
              </Select>
            </Field>
          </div>
          <Field label="Lead stage"><Chips label="Lead stage" options={stages.map((s) => ({ key: s.key, label: s.name }))} value={f.lead_stage} onChange={(v) => set("lead_stage", v)} /></Field>
          <Field label="Source"><Chips label="Source" options={sources.map((s) => ({ key: s, label: s }))} value={f.source} onChange={(v) => set("source", v)} /></Field>
          {tags.length > 0 && <>
            <Field label="Has any of these tags"><Chips label="Has tags" options={tags.map((t) => ({ key: t, label: t }))} value={f.tags_any} onChange={(v) => set("tags_any", v)} /></Field>
            <Field label="Doesn't have these tags"><Chips label="Not tags" options={tags.map((t) => ({ key: t, label: t }))} value={f.tags_none} onChange={(v) => set("tags_none", v)} /></Field>
          </>}
        </div>
      </Card>
      <div className="space-y-3 lg:sticky lg:top-20">
        <Card>
          <CardHeader title="Who's in it" subtitle={describeFilter(cleanFilter(f))} />
          <div className="px-5 pb-5 space-y-3" aria-live="polite">
            <div className="flex items-end gap-2">
              <span className="text-4xl font-bold tabular-nums">{preview?.total ?? "–"}</span>
              <span className="text-muted pb-1">{preview?.total === 1 ? "person" : "people"}</span>
              {loading && <Loader2 size={16} className="animate-spin text-muted mb-2" />}
            </div>
            {preview?.reachable != null && <p className="text-xs text-muted">{preview.reachable} can get texts (opted in). Everyone with an email can get email.</p>}
            <ul className="space-y-1.5">
              {preview?.sample.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-sm"><Avatar name={`${p.first_name} ${p.last_name}`} size={24} /><span className="truncate">{p.first_name} {p.last_name}</span><RiskDot risk={p.risk} /></li>
              ))}
              {preview && preview.total > (preview.sample.length) && <li className="text-xs text-muted">and {preview.total - preview.sample.length} more</li>}
              {preview?.total === 0 && <li className="text-sm text-muted flex items-center gap-2"><Users2 size={16} />No one matches yet.</li>}
            </ul>
          </div>
        </Card>
        {res?.error && <p role="alert" className="text-sm text-red-600">{res.error}</p>}
        {res?.ok && <p className="text-sm text-emerald-700">{res.ok}</p>}
        <div className="grid gap-2">
          <Button size="lg" disabled={pending} onClick={() => save()}>{pending && <Loader2 size={16} className="animate-spin" />}Save segment</Button>
          <Button size="lg" variant="outline" disabled={pending} onClick={() => save((sid) => { void newCampaign(sid); })}><Megaphone size={16} />Save and send a campaign</Button>
          {id && <Button variant="outline" className="text-red-600" disabled={pending} onClick={async () => { if (await askText("Delete this segment? Campaigns already sent keep their results.", "Delete segment", true)) start(() => deleteSegment(id)); }}><Trash2 size={16} />Delete</Button>}
        </div>
      </div>
    </div>
  );
}
