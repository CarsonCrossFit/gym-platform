"use client";
import { buzz } from "@/components/phone-helpers";
import { painLabel } from "@/lib/pain";
import { useState, useTransition, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { Avatar, Badge, Button, Input } from "@/components/ui";
import { Sheet } from "@/components/sheet";
import { checkIn, undoCheckIn, cancelBooking, bookClass, searchPeople, type BookResult } from "@/lib/booking-actions";
import { cn } from "@/lib/utils";
import { Check, UserPlus, Loader2, MoreHorizontal, Search } from "lucide-react";
import type { RosterRow } from "@/lib/roster";

const TONE: Record<string, string> = { red: "text-red-700", yellow: "text-amber-700", green: "text-emerald-700", blue: "text-blue-700", violet: "text-violet-700", gray: "text-muted", pink: "text-pink-700", outline: "text-muted" };
const STATUS: Record<string, { label: string; tone: "green" | "gray" | "red" | "yellow" | "blue" }> = {
  attended: { label: "Checked in", tone: "green" }, booked: { label: "Booked", tone: "blue" }, waitlisted: { label: "Waitlist", tone: "yellow" },
  no_show: { label: "No-show", tone: "red" }, late_cancelled: { label: "Late cancel", tone: "yellow" }, cancelled: { label: "Cancelled", tone: "gray" },
};

/**
 * Class roster for coaches (phone) and the front desk. Tap the circle to check someone in (tap again to undo).
 * Walk-ins are added from search; staff overrides skip the class size and plan limits but never the waiver.
 */
export function Roster({ sessionId, rows, profileBase, canWaive, started }: { sessionId: string; rows: RosterRow[]; profileBase: string; canWaive: boolean; started: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<(BookResult & { pid?: string }) | null>(null);
  const [menu, setMenu] = useState<RosterRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [, start] = useTransition();
  const active = rows.filter((r) => ["booked", "attended", "no_show"].includes(r.status));
  const waiting = rows.filter((r) => r.status === "waitlisted");
  const gone = rows.filter((r) => ["cancelled", "late_cancelled"].includes(r.status));

  const toggle = (r: RosterRow) => {
    if (busy === r.booking_id) return; // a quick second tap doesn't undo the first
    setBusy(r.booking_id); setMsg(null);
    start(async () => {
      const res = r.status === "attended" ? await undoCheckIn(r.booking_id) : await checkIn(r.person_id, sessionId, "coach");
      if (!res.ok) setMsg({ ...res, pid: r.person_id }); else if (r.status !== "attended") buzz();
      setBusy(null); router.refresh();
    });
  };
  useResumeAfterWaiver(sessionId, started, (m) => { setMsg(m); router.refresh(); });

  const Row = ({ r }: { r: RosterRow }) => (
    // one compact row (about 48px), so a class of 12 fits on one phone screen; flags are one line of colored words
    <li className="flex items-center gap-2.5 pl-3 pr-1.5 py-px min-h-[46px]">
      <Link href={`${profileBase}/${r.person_id}`} className="shrink-0 min-h-0" tabIndex={-1} aria-hidden><Avatar name={r.name} src={r.photo} size={32} /></Link>
      <div className="flex-1 min-w-0">
        <Link href={`${profileBase}/${r.person_id}`} className="font-medium leading-5 block truncate min-h-0">{r.name}</Link>
        {(r.flags.length > 0 || (r.status !== "booked" && r.status !== "attended")) && (
          <p className="truncate text-xs leading-4">
            {r.status !== "booked" && r.status !== "attended" && <span className={TONE[STATUS[r.status]?.tone ?? "gray"]}>{r.position ? `#${r.position} on waitlist` : STATUS[r.status]?.label}{r.flags.length ? " · " : ""}</span>}
            {r.flags.slice(0, 4).map((f, i) => <span key={f.label} className={TONE[f.tone] ?? "text-muted"}>{i ? " · " : ""}{f.label}</span>)}
          </p>
        )}
      </div>
      <button type="button" onClick={() => setMenu(r)} className="h-11 w-11 shrink-0 grid place-items-center rounded-lg text-muted hover:bg-black/5" aria-label={`More for ${r.name}`}><MoreHorizontal size={18} /></button>
      {["booked", "attended", "no_show"].includes(r.status) && (
        <button onClick={() => toggle(r)} disabled={busy === r.booking_id} aria-pressed={r.status === "attended"}
          aria-label={r.status === "attended" ? `Undo check-in for ${r.name}` : `Check in ${r.name}`}
          className={cn("h-11 w-11 shrink-0 rounded-full border-2 grid place-items-center transition active:scale-95",
            r.status === "attended" ? "bg-emerald-500 border-emerald-500 text-white" : "border-zinc-300 text-transparent hover:border-emerald-400")}>
          {busy === r.booking_id ? <Loader2 size={20} className="animate-spin text-muted" /> : <Check size={20} strokeWidth={3} />}
        </button>
      )}
    </li>
  );

  return (
    <div className="space-y-4">
      {msg && !msg.ok && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{msg.message}<WaiverFix res={msg} personId={msg.pid ?? null} act="checkin" /></div>}
      <div className="rounded-[var(--radius-card)] border border-line bg-surface">
        <div className="pl-3 pr-1.5 py-px flex items-center justify-between border-b border-line">
          <p className="font-semibold">In class <span className="text-muted font-normal">· {active.filter((r) => r.status === "attended").length} of {active.length} checked in</span></p>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}><UserPlus size={14} />Add</Button>
        </div>
        {active.length === 0 ? <p className="px-4 py-4 text-sm text-muted">Nobody booked yet.</p> : <ul className="divide-y divide-line">{active.map((r) => <Row key={r.booking_id} r={r} />)}</ul>}
      </div>
      {waiting.length > 0 && (
        <div className="rounded-[var(--radius-card)] border border-line bg-surface">
          <p className="px-4 pt-3 pb-1 font-semibold">Waitlist <span className="text-muted font-normal">· moves up automatically{started ? "" : " until 1 hour before"}</span></p>
          <ul className="divide-y divide-line">{waiting.map((r) => <Row key={r.booking_id} r={r} />)}</ul>
        </div>
      )}
      {gone.length > 0 && (
        <details className="rounded-[var(--radius-card)] border border-line bg-surface">
          <summary className="px-4 py-3 text-sm font-medium cursor-pointer">Cancelled ({gone.length})</summary>
          <ul className="divide-y divide-line border-t border-line">{gone.map((r) => <Row key={r.booking_id} r={r} />)}</ul>
        </details>
      )}

      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.name ?? ""}>
        {menu && <RowMenu r={menu} canWaive={canWaive} profile={`${profileBase}/${menu.person_id}`} onDone={(m) => { setMenu(null); setMsg(m); router.refresh(); }} sessionId={sessionId} />}
      </Sheet>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add someone to this class">
        <AddPerson sessionId={sessionId} checkInToo={started} onDone={(m) => { setAdding(false); setMsg(m); router.refresh(); }} />
      </Sheet>
    </div>
  );
}

function RowMenu({ r, canWaive, profile, onDone, sessionId }: { r: RosterRow; canWaive: boolean; profile: string; onDone: (m: BookResult | null) => void; sessionId: string }) {
  const [pending, start] = useTransition();
  const [waive, setWaive] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1 mb-2">{r.flags.map((f) => <Badge key={f.label} tone={f.tone}>{f.label}</Badge>)}</div>
      {r.feeling && (
        <div className="rounded-xl bg-bg px-3 py-2 text-sm" data-testid="roster-feeling">
          <span className="font-medium">How they feel:</span> {[r.feeling.energy != null && `energy ${r.feeling.energy}/5`, r.feeling.sleep != null && `sleep ${r.feeling.sleep}/5`, r.feeling.soreness != null && `soreness ${r.feeling.soreness}/5`].filter(Boolean).join(" · ") || "no scores"}
          {!!r.feeling.pain.length && <p className="text-red-700 font-medium mt-0.5">Pain: {r.feeling.pain.map(painLabel).join(", ")}</p>}
          {r.feeling.note && <p className="text-muted mt-0.5">“{r.feeling.note}”</p>}
        </div>
      )}
      <Link href={profile} className="flex h-12 items-center rounded-lg border border-line px-4 font-medium">Open profile &amp; notes</Link>
      {["booked", "waitlisted"].includes(r.status) && <>
        {canWaive && r.status === "booked" && <label className="flex items-center gap-2 text-sm py-1"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Don&apos;t count it as a late cancel</label>}
        <Button variant="outline" size="lg" className="w-full text-red-700" disabled={pending} onClick={() => start(async () => onDone(await cancelBooking(r.booking_id, waive)))}>
          {r.status === "waitlisted" ? "Take off the waitlist" : "Cancel booking"}
        </Button>
      </>}
      {r.status === "waitlisted" && <Button size="lg" className="w-full" disabled={pending} onClick={() => start(async () => onDone(await bookClass(sessionId, r.person_id, true)))}>Move into class now</Button>}
      {["cancelled", "late_cancelled"].includes(r.status) && <Button size="lg" className="w-full" disabled={pending} onClick={() => start(async () => onDone(await bookClass(sessionId, r.person_id, true)))}>Book again</Button>}
    </div>
  );
}


/**
 * A "Sign the waiver" link from a staff screen: after signing, come back to THIS screen (not the member schedule)
 * and finish what was started for that person (book them in, check them in).
 */
export function goSignWaiver(href: string, personId: string, act: "book" | "checkin" | "walkin", extra: Record<string, string> = {}) {
  if (!href.startsWith("/sign/")) { window.location.href = href; return; }
  const here = new URL(window.location.href);
  for (const [k, v] of Object.entries(extra)) here.searchParams.set(k, v);
  here.searchParams.set("resume", personId); here.searchParams.set("resume_do", act);
  const u = new URL(href, window.location.origin);
  u.searchParams.set("back", here.pathname + here.search);
  window.location.href = u.pathname + u.search;
}

/** The link shown under a "sign the waiver first" message on staff screens. */
export function WaiverFix({ res, personId, act, extra }: { res: BookResult; personId: string | null; act: "book" | "checkin" | "walkin"; extra?: Record<string, string> }) {
  if (!res.fix_href) return null;
  if (!personId || !res.fix_href.startsWith("/sign/")) return <> <Link className="underline font-medium" href={res.fix_href}>{res.fix_label}</Link></>;
  return <> <button type="button" data-testid="waiver-fix" className="underline font-medium" onClick={() => goSignWaiver(res.fix_href!, personId, act, extra)}>{res.fix_label ?? "Sign the waiver"}</button></>;
}

/** Back from signing a waiver (?resume=<person>): book them into the class (and check them in for a walk-in or once it has started). */
export function useResumeAfterWaiver(sessionId: string | null, started: boolean, done: (m: BookResult | null) => void) {
  const router = useRouter();
  const ran = useRef(false);
  const cb = useRef(done);
  useEffect(() => { cb.current = done; });
  useEffect(() => {
    if (ran.current || !sessionId) return;
    const u = new URL(window.location.href);
    const pid = u.searchParams.get("resume");
    if (!pid) return;
    ran.current = true;
    const act = u.searchParams.get("resume_do");
    u.searchParams.delete("resume"); u.searchParams.delete("resume_do");
    router.replace(u.pathname + u.search, { scroll: false });
    (async () => {
      let r: BookResult = { ok: true };
      if (act !== "checkin") r = await bookClass(sessionId, pid, true);
      // walk-ins (and anyone once class has started) are checked in too: they're standing right there
      if (r.ok && (act === "checkin" || act === "walkin" || started)) r = await checkIn(pid, sessionId, "coach");
      if (r.ok) buzz();
      cb.current(r.ok ? null : r);
    })();
  }, [sessionId, started, router]);
}

export function AddPerson({ sessionId, onDone, extraParams, checkInToo = false }: { sessionId: string; onDone: (m: BookResult | null) => void; extraParams?: Record<string, string>; checkInToo?: boolean }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<{ id: string; first_name: string; last_name: string; photo_url: string | null; status: string }[]>([]);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<(BookResult & { pid?: string }) | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(async () => setList(q.trim().length >= 2 ? await searchPeople(q) : []), 200);
  }, [q]);
  return (
    <div className="space-y-3">
      <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-muted" /><Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or last 4 of phone" className="pl-9" /></div>
      {err && !err.ok && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-900">{err.message}<WaiverFix res={err} personId={err.pid ?? null} act={checkInToo ? "walkin" : "book"} extra={extraParams} /></div>}
      <ul className="divide-y divide-line">
        {list.map((p) => (
          <li key={p.id}>
            <button disabled={pending} onClick={() => start(async () => { let r = await bookClass(sessionId, p.id, true); if (r.ok && checkInToo) r = await checkIn(p.id, sessionId, "coach"); if (r.ok) onDone(null); else setErr({ ...r, pid: p.id }); })}
              className="w-full flex items-center gap-3 py-2.5 text-left">
              <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={36} />
              <span className="flex-1 font-medium">{p.first_name} {p.last_name}</span>
              <Badge tone={p.status === "lead" ? "blue" : "gray"}>{p.status.replace("_", " ")}</Badge>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Staff can add people even when the class is full or their plan is used up. A signed waiver is still required.</p>
    </div>
  );
}
