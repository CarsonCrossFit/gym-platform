"use client";
import Link from "@/components/link";
import { CallButton } from "@/components/call-button";
import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Phone, MoveRight, GripVertical } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Button, Select } from "@/components/ui";
import { LOST_REASONS } from "@/lib/crm-text";
import { cn } from "@/lib/utils";
import { moveLead } from "./actions";
import type { LeadCard, Stage } from "@/lib/leads";

const ACCENT: Record<string, string> = {
  new: "bg-brand", contacted: "bg-sky-500", intro_booked: "bg-violet-500", intro_showed: "bg-violet-700",
  offer_made: "bg-amber-500", no_show: "bg-red-500", won: "bg-emerald-500", lost: "bg-zinc-400",
};

export function Board({ stages, leads, owners, today, tz }: { stages: Stage[]; leads: LeadCard[]; owners: Record<string, string>; today: string; tz: string }) {
  const router = useRouter();
  const [items, setOptimistic] = useOptimistic(leads, (cur: LeadCard[], m: { id: string; stage: string }) =>
    cur.map((l) => (l.id === m.id ? { ...l, stage: m.stage, stage_changed_at: new Date().toISOString() } : l)));
  const [, start] = useTransition();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [lost, setLost] = useState<LeadCard | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const move = (l: LeadCard, stage: string) => {
    if (l.stage === stage) return;
    if (stage === "lost") { setReason(""); setLost(l); return; }
    setErr(null);
    start(async () => {
      setOptimistic({ id: l.id, stage });
      const r = await moveLead(l.id, stage);
      if (r.error) setErr(r.error);
      router.refresh();
    });
  };

  return (
    <>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">{err}</p>}
      <p className="text-xs text-muted mb-3 hidden md:block">Drag a card to move it. Won and Lost show the last 30 days.</p>
      <div className="flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 lg:-mx-8 lg:px-8 snap-x">
        {stages.map((s) => {
          const col = items.filter((l) => l.stage === s.key);
          return (
            <section key={s.key} aria-label={s.name}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(s.key); } }}
              onDragLeave={() => setOver((o) => (o === s.key ? null : o))}
              onDrop={(e) => { e.preventDefault(); const l = items.find((x) => x.id === drag); setDrag(null); setOver(null); if (l) move(l, s.key); }}
              className={cn("snap-start shrink-0 w-[272px] rounded-2xl bg-zinc-100/70 p-2 flex flex-col max-h-[calc(100dvh-260px)] min-h-40 transition",
                over === s.key && "ring-2 ring-brand bg-brand-soft/60")}>
              <header className="flex items-center gap-2 px-2 pt-1 pb-2">
                <span className={cn("size-2.5 rounded-full", ACCENT[s.key] ?? "bg-zinc-400")} />
                <h3 className="text-sm font-semibold">{s.name}</h3>
                <span className="ml-auto text-xs text-muted tabular-nums">{col.length}</span>
              </header>
              <div className="space-y-2 overflow-y-auto px-0.5 pb-1">
                {col.length === 0 && <p className="text-xs text-muted text-center py-6">{drag ? "Drop here" : "No one here"}</p>}
                {col.map((l) => (
                  <Card key={l.id} l={l} stages={stages} owner={l.owner_user_id ? owners[l.owner_user_id] : null} today={today} tz={tz}
                    dragging={drag === l.id} onDragStart={() => setDrag(l.id)} onDragEnd={() => { setDrag(null); setOver(null); }} onMove={(k) => move(l, k)} />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <Dialog open={!!lost} onClose={() => setLost(null)} title={`Why didn't ${lost?.first_name ?? "they"} join?`}>
        <div className="grid grid-cols-2 gap-2">
          {LOST_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)} aria-pressed={reason === r}
              className={cn("min-h-11 px-3 rounded-lg border text-sm font-medium text-left", reason === r ? "border-brand bg-brand-soft text-brand-strong" : "border-line")}>{r}</button>
          ))}
        </div>
        <Button size="lg" className="w-full mt-4" disabled={!reason} onClick={() => {
          const l = lost!;
          setLost(null);
          start(async () => {
            setOptimistic({ id: l.id, stage: "lost" });
            const r = await moveLead(l.id, "lost", reason);
            if (r.error) setErr(r.error);
            router.refresh();
          });
        }}>Move to Lost</Button>
      </Dialog>
    </>
  );
}

function Card({ l, stages, owner, today, tz, dragging, onDragStart, onDragEnd, onMove }: {
  l: LeadCard; stages: Stage[]; owner: string | null; today: string; tz: string; dragging: boolean;
  onDragStart: () => void; onDragEnd: () => void; onMove: (k: string) => void;
}) {
  const days = Math.floor((Date.now() - new Date(l.stage_changed_at).getTime()) / 86400000);
  const overdue = l.next_follow_up && l.next_follow_up < today && !["won", "lost"].includes(l.stage);
  const dueToday = l.next_follow_up === today;
  const contact = l.last_contact_at ? Math.floor((Date.now() - new Date(l.last_contact_at).getTime()) / 86400000) : null;
  return (
    <article draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.id); onDragStart(); }} onDragEnd={onDragEnd}
      className={cn("group rounded-xl bg-surface border border-line transition cursor-grab active:cursor-grabbing", dragging && "opacity-40")}>
      <Link href={`/admin/leads/${l.id}`} className="block p-3 pb-2" draggable={false}>
        <div className="flex items-start gap-2">
          <p className="font-semibold text-[14px] leading-tight flex-1 truncate">{l.first_name} {l.last_name}</p>
          <GripVertical size={14} className="text-zinc-300 shrink-0 hidden md:block" aria-hidden />
        </div>
        <p className="text-xs text-muted mt-0.5 truncate">{[l.source, l.interest].filter(Boolean).join(" · ") || "No source"}</p>
        {l.intro_at && l.intro_status === "booked" && (
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-violet-700 bg-violet-50 rounded-md px-1.5 py-0.5">
            <CalendarClock size={12} />Intro {new Date(l.intro_at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: tz })}
          </p>
        )}
        {l.stage === "lost" && l.lost_reason && <p className="mt-1.5 text-xs text-muted">Reason: {l.lost_reason}</p>}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
          <span title="Days in this stage">{days === 0 ? "Today" : `${days}d in stage`}</span>
          {contact != null && <span title="Last contact">{contact === 0 ? "Contacted today" : `Contacted ${contact}d ago`}</span>}
          {contact == null && !["won", "lost"].includes(l.stage) && <span className="text-red-600 font-medium">Not contacted</span>}
          {l.next_follow_up && !["won", "lost"].includes(l.stage) && (
            <span className={cn(overdue && "text-red-600 font-semibold", dueToday && "text-amber-700 font-semibold")}>
              {overdue ? "Follow-up overdue" : dueToday ? "Follow up today" : `Follow up ${new Date(`${l.next_follow_up}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`}
            </span>
          )}
        </div>
      </Link>
      <div className="flex items-center gap-1 border-t border-line px-2 py-1">
        {owner && <span className="text-xs text-muted truncate flex-1" title="Lead owner">{owner.split(" ")[0]}</span>}
        {!owner && <span className="text-xs text-amber-700 flex-1">No owner</span>}
        <CallButton personId={l.person_id} name={`${l.first_name} ${l.last_name}`.trim()} phone={l.phone} className="grid h-11 w-11 sm:h-8 sm:w-8 place-items-center rounded-lg text-muted hover:text-ink hover:bg-black/5" aria-label={`Call ${l.first_name}`}><Phone size={14} /></CallButton>
        <label className="relative p-2 text-muted hover:text-ink cursor-pointer" title="Move to…">
          <MoveRight size={14} aria-hidden />
          <span className="sr-only">Move {l.first_name} to</span>
          <Select value={l.stage} onChange={(e) => onMove(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer h-full w-full">
            {stages.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
          </Select>
        </label>
      </div>
    </article>
  );
}
