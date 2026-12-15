"use client";
import { leaveSheetTo } from "@/lib/use-back-close";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCcw, PenSquare, Loader2, Search } from "lucide-react";
import { Button, Select, Avatar } from "@/components/ui";
import { Dialog } from "@/components/dialog";
import { searchPeople } from "@/lib/booking-actions";
import { setConversation, markRead } from "./actions";
import type { StaffUser } from "@/lib/leads";

/**
 * Checks the inbox every few seconds while the tab is visible and reloads the page only when something changed
 * (a new text, a conversation read or closed), so new texts show up without reloading the whole screen all day.
 */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    let last: string | null = null, busy = false, dead = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/inbox/stamp", { cache: "no-store" });
        if (!r.ok) return;
        const { s } = (await r.json()) as { s: string };
        if (!dead && last !== null && s !== last) router.refresh();
        last = s;
      } catch { /* offline: try again next time */ } finally { busy = false; }
    };
    void check();
    const t = setInterval(check, seconds * 1000);
    const vis = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", vis);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [router, seconds]);
  return null;
}

export function MarkRead({ personId }: { personId: string }) {
  const router = useRouter();
  useEffect(() => { markRead(personId).then(() => router.refresh()); }, [personId, router]);
  return null;
}

export function ThreadHeaderActions({ personId, assigned, status, staff }: { personId: string; assigned: string | null; status: string; staff: StaffUser[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (patch: Parameters<typeof setConversation>[1]) => start(async () => { await setConversation(personId, patch); router.refresh(); });
  return (
    <div className="flex items-center gap-2">
      {pending && <Loader2 size={16} className="animate-spin text-muted" />}
      <Select aria-label="Assigned to" value={assigned ?? ""} className="h-9 w-36 text-sm" onChange={(e) => run({ assigned_to: e.target.value || null })}>
        <option value="">Unassigned</option>
        {staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name}</option>)}
      </Select>
      {status === "done"
        ? <Button variant="outline" onClick={() => run({ status: "open" })}><RotateCcw size={15} />Reopen</Button>
        : <Button variant="outline" onClick={() => run({ status: "done" })}><CheckCircle2 size={15} />Done</Button>}
    </div>
  );
}

type Hit = { id: string; first_name: string; last_name: string; preferred_name: string | null; photo_url: string | null; status: string };

export function NewMessageButton({ startOpen = false }: { startOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const find = (v: string) => {
    setQ(v);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(async () => setHits(v.trim().length >= 2 ? ((await searchPeople(v)) as Hit[]) : []), 200);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}><PenSquare size={16} />New message</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Message someone">
        <div className="space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input autoFocus value={q} onChange={(e) => find(e.target.value)} placeholder="Name, email or phone" aria-label="Find a person"
              className="w-full h-11 rounded-lg border border-line pl-9 pr-3 outline-none focus:ring-2 focus:ring-brand" />
          </div>
          <ul className="divide-y divide-line">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => { leaveSheetTo(router, `/admin/messages?c=${h.id}`); setOpen(false); }}
                  className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-zinc-50 rounded-lg px-1">
                  <Avatar name={`${h.first_name} ${h.last_name}`} src={h.photo_url} size={32} />
                  <span className="font-medium">{h.preferred_name || h.first_name} {h.last_name}</span>
                  <span className="ml-auto text-xs text-muted capitalize">{h.status.replace("_", " ")}</span>
                </button>
              </li>
            ))}
            {q.trim().length >= 2 && hits.length === 0 && <li className="py-3 text-sm text-muted">No one found.</li>}
          </ul>
        </div>
      </Dialog>
    </>
  );
}
