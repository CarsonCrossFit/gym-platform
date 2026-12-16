import Link from "@/components/link";
import { CallButton } from "@/components/call-button";
import { notFound } from "next/navigation";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Avatar, Badge, Notice } from "@/components/ui";
import { relDays, fmtDate, ageFrom } from "@/lib/utils";
import { memberFlags } from "@/lib/flags";
import { CoachNote } from "./note";
import { MessageSquareText, Phone } from "lucide-react";
import { SetCrumb } from "@/components/breadcrumbs";

export default async function CoachMember({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(STAFF);
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: p } = await supabase.from("people").select("id, first_name, last_name, preferred_name, photo_url, phone, risk, last_visit_at, status, birthday, joined_on, injury_note, emergency_name, emergency_phone, emergency_relation").eq("id", id).eq("gym_id", ctx.gymId).single();
  if (!p) notFound();
  const [{ data: ws }, { data: visits, count }, { data: notes }] = await Promise.all([
    supabase.from("people_waiver_status").select("waiver_status").eq("person_id", id).single(),
    supabase.from("check_ins").select("id, checked_in_at, class_name", { count: "exact" }).eq("person_id", id).order("checked_in_at", { ascending: false }).limit(5),
    supabase.from("activities").select("id, body, kind, created_at").eq("person_id", id).in("kind", ["note", "call", "system"]).order("created_at", { ascending: false }).limit(10),
  ]);
  const flags = memberFlags(p, ws?.waiver_status);
  const age = ageFrom(p.birthday);
  return (
    <div className="space-y-5">
      <SetCrumb id={id} label={`${p.preferred_name || p.first_name} ${p.last_name}`.trim()} />
      <div className="flex items-center gap-4">
        <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={64} />
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{p.preferred_name || p.first_name} {p.last_name}</h1>
          <p className="text-sm text-muted">{count ?? 0} visits · last {relDays(p.last_visit_at).toLowerCase()}{age !== null ? ` · ${age}` : ""}</p>
        </div>
      </div>
      {flags.length > 0 && <div className="flex flex-wrap gap-1.5">{flags.map((f) => <Badge key={f.label} tone={f.tone}>{f.label}</Badge>)}</div>}
      {p.injury_note && <Notice tone="blue" title="Injury / health note">{p.injury_note}</Notice>}
      {p.phone && (
        <div className="grid grid-cols-2 gap-2">
          <a href={`sms:${p.phone}`} className="h-12 rounded-lg bg-brand text-brand-fg font-medium flex items-center justify-center gap-2"><MessageSquareText size={18} />Text</a>
          <CallButton personId={p.id} name={`${p.first_name} ${p.last_name}`.trim()} phone={p.phone} className="h-12 rounded-lg border border-line bg-surface font-medium flex items-center justify-center gap-2"><Phone size={18} />Call</CallButton>
        </div>
      )}
      <CoachNote personId={p.id} />
      <Card>
        <p className="px-4 pt-4 font-semibold">Notes</p>
        <ul className="divide-y divide-line">
          {(notes ?? []).map((n) => <li key={n.id} className="px-4 py-3 text-sm"><p>{n.body}</p><p className="text-xs text-muted">{fmtDate(n.created_at)}</p></li>)}
          {!notes?.length && <li className="px-4 py-3 text-sm text-muted">No notes yet.</li>}
        </ul>
      </Card>
      <Card>
        <p className="px-4 pt-4 font-semibold">Recent visits</p>
        <ul className="divide-y divide-line">
          {(visits ?? []).map((v) => <li key={v.id} className="px-4 py-2.5 text-sm flex justify-between"><span>{v.class_name ?? "Visit"}</span><span className="text-muted">{fmtDate(v.checked_in_at)}</span></li>)}
          {!visits?.length && <li className="px-4 py-3 text-sm text-muted">No visits yet.</li>}
        </ul>
      </Card>
      {p.emergency_name && (
        <Card className="p-4 text-sm">
          <p className="font-semibold">Emergency contact</p>
          <p>{p.emergency_name}{p.emergency_relation ? ` (${p.emergency_relation})` : ""} · <a className="underline" href={`tel:${p.emergency_phone}`}>{p.emergency_phone}</a></p>
        </Card>
      )}
    </div>
  );
}
