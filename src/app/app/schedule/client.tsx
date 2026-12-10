"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui";
import { bookClass, cancelBooking, type BookResult } from "@/lib/booking-actions";
import { spotsLabel, fmtTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast as showToast } from "@/components/toast";
import { buzz } from "@/components/phone-helpers";
import { Check, Clock, Loader2, CalendarPlus, AlertCircle, PartyPopper } from "lucide-react";

export type ClassItem = {
  id: string; name: string; starts_at: string; ends_at: string; color: string; coach: string; room: string | null; note: string | null;
  capacity: number; booked: number; waiting: number; cancelled: boolean; cancel_reason: string | null;
  booking: { id: string; status: string; position?: number | null } | null; lateAt: string;
  ages?: string | null; ageBlock?: string | null;
};

/** Member class list: one big button per class. Blocked bookings explain why and offer the one-tap fix. */
export function ClassList({ items, personId, personName, tz }: { items: ClassItem[]; personId: string; personName: string | null; tz: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<BookResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ClassItem | null>(null);
  const [, start] = useTransition();
  // a second tap while the first is still on its way does nothing (no double booking or double cancel)
  const lock = useRef(new Set<string>());
  const once = (id: string, fn: () => Promise<void>) => {
    if (lock.current.has(id)) return;
    lock.current.add(id);
    start(async () => { try { await fn(); } finally { lock.current.delete(id); } });
  };

  const book = (c: ClassItem) => {
    setBusy(c.id); setToast(null);
    once(c.id, async () => {
      const r = await bookClass(c.id, personId);
      setBusy(null);
      if (!r.ok) { setBlocked(r); return; }
      buzz();
      setToast(r.status === "waitlisted" ? `You're #${r.position} on the waitlist. We'll text you if a spot opens.`
        : r.status === "already" ? "Already booked." : `Booked${personName ? ` for ${personName}` : ""}! See you at ${fmtTime(c.starts_at, tz)}.${r.credits_left != null ? ` ${r.credits_left} class${r.credits_left === 1 ? "" : "es"} left on your pack.` : ""}`);
      router.refresh();
    });
  };
  const cancel = (c: ClassItem) => {
    if (!c.booking) return;
    const wasWaiting = c.booking.status === "waitlisted";
    setConfirm(null); setBusy(c.id); setToast(null);
    once(c.id, async () => {
      const r = await cancelBooking(c.booking!.id);
      setBusy(null);
      if (!r.ok) { setBlocked(r); return; }
      router.refresh();
      if (r.status === "late_cancelled") { setToast("Cancelled. This counts as a late cancel."); return; }
      // not late: no fee, so a 6-second Undo puts the spot straight back
      showToast(wasWaiting ? "You left the waitlist." : `Cancelled.${r.credit_back ? " Your class credit is back." : ""}`, {
        undo: () => once(c.id, async () => {
          const b = await bookClass(c.id, personId);
          if (!b.ok) { setBlocked(b); return; }
          setToast(b.status === "waitlisted" ? `Someone on the waitlist got that spot first, so you're #${b.position} on the waitlist.` : "Back in. Your spot is booked again.");
          router.refresh();
        }),
      });
    });
  };

  if (items.length === 0) return <div className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted">No more classes this day. Try another day above.</div>;

  return (
    <div className="space-y-2.5">
      {toast && <div role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900 flex gap-2"><PartyPopper size={18} className="shrink-0" />{toast}</div>}
      {items.map((c) => {
        const full = c.booked >= c.capacity;
        const st = c.booking?.status;
        return (
          <div key={c.id} className={cn("rounded-2xl border bg-surface p-4", st === "booked" || st === "attended" ? "border-emerald-300" : "border-line", c.cancelled && "opacity-60")}
            style={{ boxShadow: `inset 4px 0 0 ${c.color}` }}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-lg font-bold tabular-nums leading-tight">{fmtTime(c.starts_at, tz)}</p>
                <p className={cn("font-semibold", c.cancelled && "line-through")}>{c.name}{c.ages && <span className="ml-2 align-middle text-xs font-semibold rounded-full bg-violet-50 text-violet-700 px-2 py-0.5">{c.ages}</span>}</p>
                <p className="text-sm text-muted truncate">{[c.coach, c.room].filter(Boolean).join(" · ") || " "}</p>
                {c.note && <p className="text-sm mt-1">{c.note}</p>}
              </div>
              <div className="text-right shrink-0">
                {c.cancelled ? <p className="text-sm font-medium text-red-700">Cancelled</p>
                  : <p className={cn("text-xs font-medium", full ? "text-amber-800" : c.capacity - c.booked <= 3 ? "text-orange-700" : "text-muted")}>{spotsLabel(c.capacity, c.booked, c.waiting)}</p>}
              </div>
            </div>
            {c.cancelled ? c.cancel_reason && <p className="text-sm text-muted mt-2">{c.cancel_reason}</p> : (
              <div className="mt-3 flex gap-2">
                {st === "booked" || st === "attended" ? <>
                  <div className="flex-1 h-12 rounded-xl bg-emerald-50 text-emerald-800 font-semibold flex items-center justify-center gap-2"><Check size={18} />{st === "attended" ? "Checked in" : "Booked"}</div>
                  {st === "booked" && <Button variant="outline" size="lg" disabled={busy === c.id} onClick={() => (new Date() > new Date(c.lateAt) ? setConfirm(c) : cancel(c))}>Cancel</Button>}
                  <a href={`/api/ics/booking/${c.booking!.id}`} className="h-12 w-12 shrink-0 rounded-lg border border-line grid place-items-center" aria-label="Add to calendar"><CalendarPlus size={18} /></a>
                </> : st === "waitlisted" ? <>
                  <div className="flex-1 h-12 rounded-xl bg-amber-50 text-amber-900 font-semibold flex items-center justify-center gap-2"><Clock size={18} />#{c.booking!.position ?? "?"} on waitlist</div>
                  <Button variant="outline" size="lg" disabled={busy === c.id} onClick={() => cancel(c)}>Leave</Button>
                </> : c.ageBlock ? (
                  <div className="flex-1 min-h-12 rounded-xl bg-bg text-muted text-sm font-medium flex items-center justify-center text-center px-3" data-age-block>{c.ageBlock}</div>
                ) : (
                  <Button size="lg" variant={full ? "outline" : "primary"} className="flex-1" disabled={busy === c.id} onClick={() => book(c)}>
                    {busy === c.id && <Loader2 size={18} className="animate-spin" />}
                    {full ? "Join waitlist" : personName ? `Book for ${personName}` : "Book"}
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}

      <Sheet open={!!blocked} onClose={() => setBlocked(null)} title="Can't book that one yet">
        <div className="flex gap-3">
          <AlertCircle size={22} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-base">{blocked?.message}</p>
        </div>
        <div className="mt-5 space-y-2">
          {blocked?.fix_href && <Link href={blocked.fix_href} className="h-12 w-full rounded-lg bg-brand text-brand-fg font-medium flex items-center justify-center">{blocked.fix_label ?? "Fix it"}</Link>}
          <Button variant="ghost" size="lg" className="w-full" onClick={() => setBlocked(null)}>Close</Button>
        </div>
      </Sheet>

      <Sheet open={!!confirm} onClose={() => setConfirm(null)} title="Cancel this late?">
        <p className="text-base">It&apos;s inside the cancellation window, so this counts as a <b>late cancel</b>{confirm ? "" : ""}. Cancelling still frees your spot for someone on the waitlist.</p>
        <div className="mt-5 space-y-2">
          <Button variant="danger" size="lg" className="w-full" onClick={() => confirm && cancel(confirm)}>Cancel anyway</Button>
          <Button variant="ghost" size="lg" className="w-full" onClick={() => setConfirm(null)}>Keep my spot</Button>
        </div>
      </Sheet>
    </div>
  );
}
