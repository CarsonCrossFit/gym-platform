"use client";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "@/components/link";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui";
import { bookClass, cancelBooking, type BookResult } from "@/lib/booking-actions";
import { spotsLabel, fmtTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast as showToast } from "@/components/toast";
import { buzz } from "@/components/phone-helpers";
import { startNav } from "@/components/tap-feedback";
import { Check, Clock, Loader2, CalendarPlus, CalendarDays, Dumbbell, ChevronRight, AlertCircle, PartyPopper, Search, X, UserPlus, HeartPulse, Star, Users } from "lucide-react";
import { findClassmates, inviteToClass, myInviteFavorites, setInviteFavorite, type Classmate } from "@/lib/invite-actions";
import { FeelForm, type Feel } from "@/components/feel-form";

export type ClassItem = {
  /** Link to this class's workout (today and past days only). */
  workoutHref?: string | null;
  id: string; name: string; starts_at: string; ends_at: string; color: string; coach: string; room: string | null; note: string | null;
  capacity: number; booked: number; waiting: number; cancelled: boolean; cancel_reason: string | null;
  /** Who's booked (first name + last initial); missing when the gym hides it. */
  going?: Going[];
  booking: { id: string; status: string; position?: number | null } | null; lateAt: string;
  /** When booking stops (class start, or earlier if the gym set that). */
  closesAt?: string;
  ages?: string | null; ageBlock?: string | null; planBlock?: string | null;
  /** class day, and the how-are-you-feeling check-in already sent for it */
  day?: string; feel?: Feel | null;
  /** Set when the list spans several days (search results): a heading shows where the day changes. */
  dayLabel?: string;
};

/** "Find a class": searches name, coach, room and program across every day you can book. Updates as you type. */
export function ClassSearch({ initial }: { initial: string }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  useEffect(() => {
    // only when the typed text differs from the address bar (not on first load, so ?all=1 and other filters stay put)
    if (v.trim() === (params.get("q") ?? "").trim()) return;
    const t = setTimeout(() => {
      const u = new URLSearchParams(params.toString());
      if (v.trim()) u.set("q", v.trim()); else u.delete("q");
      u.delete("all");
      start(() => router.replace(`${path}?${u}`, { scroll: false }));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }} className="relative">
      <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" inputMode="search" enterKeyHint="search" value={v} onChange={(e) => setV(e.target.value)} aria-label="Find a class"
        placeholder="Find a class, coach or time" autoComplete="off" autoCorrect="off" spellCheck={false}
        className="h-12 w-full rounded-xl border border-line bg-surface pl-10 pr-11 text-base outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 [&::-webkit-search-cancel-button]:hidden" />
      {pending ? <Loader2 size={18} className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-muted" aria-hidden />
        : v && <button type="button" onClick={() => setV("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted"><X size={18} /></button>}
    </form>
  );
}

/** Member class list: one compact row per class with its button on the right. Blocked bookings explain why and offer the one-tap fix. */
export type Going = { id: string; name: string; initials: string; photo: string | null; me: boolean };

/** A row of little faces ("who's going"); tap it to see everyone. */
function GoingRow({ going, onOpen, ended = false }: { going: Going[]; onOpen: () => void; ended?: boolean }) {
  const shown = going.slice(0, 4);
  const verb = ended ? "went" : "going";
  return (
    <button type="button" onClick={onOpen} data-going className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg text-left text-sm text-muted hover:bg-black/5 -mx-1 px-1">
      <span className="flex -space-x-1.5">
        {shown.map((g) => g.photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img key={g.id} src={g.photo} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-surface" />
          : <span key={g.id} className={cn("grid h-7 w-7 place-items-center rounded-full text-[11px] font-semibold ring-2 ring-surface", g.me ? "bg-emerald-600 text-white" : "bg-ink/80 text-white")}>{g.initials.slice(0, 1)}</span>)}
      </span>
      <span className="truncate">{going.length === 1 ? (ended ? `${going[0].me ? "You" : going[0].name} went` : `${going[0].me ? "You're" : `${going[0].name} is`} going`) : `${going.length} ${verb}`}</span>
      <span className="ml-auto text-xs font-medium text-brand-strong whitespace-nowrap">See who</span>
    </button>
  );
}

export function ClassList({ items, personId, personName, tz, empty, focus = null }: { items: ClassItem[]; personId: string; personName: string | null; tz: string; empty?: string | null; focus?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<BookResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ClassItem | null>(null);
  const [who, setWho] = useState<ClassItem | null>(null);
  const [inviting, setInviting] = useState<ClassItem | null>(null);
  const [feeling, setFeeling] = useState<ClassItem | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // keep "started" up to date while the screen stays open
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(t); }, []);
  // an invite opens the schedule on that class: bring it into view
  useEffect(() => { if (focus) document.querySelector(`[data-class-id="${focus}"]`)?.scrollIntoView({ block: "center" }); }, [focus]);
  // later in the day the finished classes sit on top: bring the next one into view
  useEffect(() => {
    if (focus) return;
    const next = document.querySelector("[data-class]:not([data-ended])");
    const prev = next?.previousElementSibling;
    if (prev?.matches("[data-ended]")) next?.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
  }, [focus, items.length]);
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
      // booked: offer the optional how-are-you-feeling check-in for that day (skipped if already sent)
      if (r.status === "booked" && c.day && !c.feel) setFeeling(c);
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

  if (items.length === 0) return empty === null ? null : <div className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted">{empty ?? "No classes this day. Try another day above."}</div>;

  return (
    <div className="space-y-2.5">
      {toast && <div role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900 flex gap-2"><PartyPopper size={18} className="shrink-0" />{toast}</div>}
      {items.map((c, i) => {
        const full = c.booked >= c.capacity;
        const st = c.booking?.status;
        const mine = st === "booked" || st === "attended";
        const started = now >= new Date(c.starts_at).getTime();
        const closed = now >= new Date(c.closesAt ?? c.starts_at).getTime();
        const ended = now >= new Date(c.ends_at).getTime();
        const head = c.dayLabel && c.dayLabel !== items[i - 1]?.dayLabel;
        return (
          <Fragment key={c.id}>
          {head && <h2 className="pt-2 text-sm font-semibold text-muted">{c.dayLabel}</h2>}
          <div data-class data-class-id={c.id} data-started={started || undefined} data-ended={ended || undefined} className={cn("rounded-2xl border bg-surface px-4 py-3 scroll-mt-28", ended && !mine && "opacity-60", mine ? "border-emerald-300" : "border-line", c.cancelled && "opacity-60", focus === c.id && "ring-2 ring-brand/40 border-brand")}
            style={{ boxShadow: `inset 4px 0 0 ${c.color}` }}>
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="flex items-baseline gap-2">
                  <span className="text-lg font-bold tabular-nums leading-tight">{fmtTime(c.starts_at, tz)}</span>
                  {c.cancelled ? <span className="text-sm font-medium text-red-700">Cancelled</span>
                    : ended ? <span className="text-xs font-medium text-muted">{st === "attended" ? "Done" : "Finished"}</span>
                    : started ? <span className="text-xs font-medium text-muted">{mine ? "In progress" : "Started"}</span>
                    : closed && !mine && st !== "waitlisted" ? <span className="text-xs font-medium text-muted">Booking closed</span>
                    : <span className={cn("text-xs font-medium", full ? "text-amber-800" : c.capacity - c.booked <= 3 ? "text-orange-700" : "text-muted")}>{spotsLabel(c.capacity, c.booked, c.waiting)}</span>}
                </p>
                <p className={cn("font-semibold leading-snug", c.cancelled && "line-through")}>{c.name}{c.ages && <span className="ml-2 align-middle text-xs font-semibold rounded-full bg-violet-50 text-violet-700 px-2 py-0.5">{c.ages}</span>}</p>
                <p className="text-sm text-muted truncate">{[c.coach, c.room].filter(Boolean).join(" · ") || " "}</p>
              </div>
              {/* One clear action on the right: Book / Join waitlist. Booked and waitlisted classes get their own row below. */}
              {!c.cancelled && !mine && st !== "waitlisted" && !c.ageBlock && !c.planBlock && !closed && (
                <Button size="lg" variant={full ? "outline" : "primary"} className={cn("shrink-0", personName || full ? "max-w-[46%] whitespace-normal leading-tight text-sm" : "w-24")} disabled={busy === c.id} onClick={() => book(c)}>
                  {busy === c.id && <Loader2 size={18} className="animate-spin" />}
                  {full ? "Join waitlist" : personName ? `Book for ${personName}` : "Book"}
                </Button>
              )}
            </div>
            {c.note && <p className="text-sm mt-1">{c.note}</p>}
            {!c.cancelled && !!c.going?.length && <GoingRow going={c.going} ended={ended} onOpen={() => setWho(c)} />}
            {/* a finished class always says who went, even when nobody checked in through the app */}
            {!c.cancelled && ended && !c.going?.length && c.going !== undefined && <p data-going-none className="mt-2 flex min-h-9 items-center gap-2 text-sm text-muted"><Users size={16} aria-hidden />Nobody checked in to this class</p>}
            {!c.cancelled && c.workoutHref && (started || ended) && (
              <Link href={c.workoutHref} data-class-workout className="mt-1 -mx-1 px-1 flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-brand-strong hover:bg-black/5">
                <Dumbbell size={16} aria-hidden />{st === "attended" || st === "booked" ? "Workout & your score" : "See the workout"}<ChevronRight size={14} className="ml-auto" aria-hidden />
              </Link>
            )}
            {c.cancelled ? c.cancel_reason && <p className="text-sm text-muted mt-2">{c.cancel_reason}</p> : (
              mine ? (<>
                <div className="mt-2.5 flex gap-2">
                  <div className="flex-1 h-11 rounded-xl bg-emerald-50 text-emerald-800 font-semibold flex items-center justify-center gap-2"><Check size={18} />{st === "attended" ? "Checked in" : "Booked"}</div>
                  {st === "booked" && !started && <Button variant="outline" className="h-11 px-3" onClick={() => setInviting(c)} aria-label="Invite a friend" data-invite><UserPlus size={18} /><span className="max-[380px]:sr-only">Invite</span></Button>}
                  {st === "booked" && !started && <Button variant="outline" disabled={busy === c.id} className="h-11" onClick={() => (new Date() > new Date(c.lateAt) ? setConfirm(c) : cancel(c))}>Cancel</Button>}
                  <a href={`/api/ics/booking/${c.booking!.id}`} className="h-11 w-11 shrink-0 rounded-lg border border-line grid place-items-center" aria-label="Add to calendar"><CalendarPlus size={18} /></a>
                </div>
                {st === "booked" && !started && c.day && (
                  <button type="button" onClick={() => setFeeling(c)} data-feel={c.feel ? "sent" : "none"} className="mt-1 -mx-1 px-1 min-h-11 w-full flex items-center gap-2 rounded-lg text-left text-sm hover:bg-black/5">
                    <HeartPulse size={16} className={c.feel?.pain.length ? "text-red-600" : "text-muted"} />
                    {c.feel ? <span className="text-muted">You told your coach how you feel{c.feel.pain.length ? " (pain flagged)" : ""}. <span className="font-medium text-brand-strong">Edit</span></span>
                      : <span className="font-medium text-brand-strong">How are you feeling? Tell your coach</span>}
                  </button>
                )}
              </>) : st === "waitlisted" ? (
                <div className="mt-2.5 flex gap-2">
                  <div className="flex-1 h-11 rounded-xl bg-amber-50 text-amber-900 font-semibold flex items-center justify-center gap-2"><Clock size={18} />#{c.booking!.position ?? "?"} on waitlist</div>
                  <Button variant="outline" disabled={busy === c.id} className="h-11" onClick={() => cancel(c)}>Leave</Button>
                </div>
              ) : c.ageBlock ? (
                <p className="mt-2 rounded-xl bg-bg text-muted text-sm font-medium px-3 py-2 text-center" data-age-block>{c.ageBlock}</p>
              ) : c.planBlock ? (
                <p className="mt-2 rounded-xl bg-bg text-muted text-sm font-medium px-3 py-2 text-center" data-plan-block>{c.planBlock}</p>
              ) : null
            )}
          </div>
          </Fragment>
        );
      })}

      <Sheet open={!!feeling} onClose={() => setFeeling(null)} title="How are you feeling?">
        {feeling && <>
          <p className="text-sm text-muted mb-3">Optional. Your coach sees this before {feeling.name} at {fmtTime(feeling.starts_at, tz)}. Flag any pain so they can adjust the workout.</p>
          <FeelForm key={feeling.id} personId={personId} onDate={feeling.day!} initial={feeling.feel ?? null} compact onSaved={() => { router.refresh(); window.setTimeout(() => setFeeling(null), 900); }} />
          <Button variant="ghost" size="lg" className="w-full mt-2" onClick={() => setFeeling(null)}>{feeling.feel ? "Close" : "Skip"}</Button>
        </>}
      </Sheet>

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

      <InviteSheet c={inviting} tz={tz} onClose={() => setInviting(null)} />

      <Sheet open={!!who} onClose={() => setWho(null)} title={who ? `${who.name} · ${fmtTime(who.starts_at, tz)}` : "Who's going"}>
        <p className="text-sm text-muted mb-3">{who?.going?.length ?? 0} {who && Date.now() >= new Date(who.ends_at).getTime() ? "in class" : "booked"}{who && who.waiting ? `, ${who.waiting} on the waitlist` : ""}</p>
        <ul className="divide-y divide-line" data-going-list>
          {(who?.going ?? []).map((g) => (
            <li key={g.id} className="flex items-center gap-3 py-2">
              {g.photo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={g.photo} alt="" className="h-9 w-9 rounded-full object-cover" />
                : <span className={cn("grid h-9 w-9 place-items-center rounded-full text-xs font-semibold text-white", g.me ? "bg-emerald-600" : "bg-ink/80")}>{g.initials}</span>}
              <span className="font-medium">{g.name}{g.me && <span className="ml-1 text-muted font-normal">(you)</span>}</span>
            </li>
          ))}
        </ul>
        <Button variant="ghost" size="lg" className="w-full mt-3" onClick={() => setWho(null)}>Close</Button>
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

/** Invite other members to a class you're booked into: favorites show first, or search by name, tap Invite. They get a notification.
 *  The star next to a name keeps them in your favorites so you don't have to search next time. */
function InviteSheet({ c, tz, onClose }: { c: ClassItem | null; tz: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Classmate[]>([]);
  const [favs, setFavs] = useState<Classmate[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  const [searching, startSearch] = useTransition();
  const close = () => { setQ(""); setPeople([]); setFavs(null); setErr(null); setSent([]); onClose(); };
  useEffect(() => {
    if (!c) return;
    let live = true;
    myInviteFavorites(c.id).then((r) => { if (live) { setFavs(r.people ?? []); if (r.error) setErr(r.error); } });
    return () => { live = false; };
  }, [c]);
  useEffect(() => {
    if (!c) return;
    const text = q.trim();
    if (text.length < 2) return;
    const t = window.setTimeout(() => startSearch(async () => {
      const r = await findClassmates(c.id, text);
      setErr(r.error ?? null); setPeople(r.people ?? []);
    }), 250);
    return () => window.clearTimeout(t);
  }, [q, c]);
  const invite = async (p: Classmate) => {
    if (!c) return false;
    setBusy(p.id); setErr(null);
    const r = await inviteToClass(c.id, p.id);
    setBusy(null);
    if (r.error) { setErr(r.error); return false; }
    setSent((x) => [...x, p.id]); buzz();
    return true;
  };
  const inviteOne = async (p: Classmate) => { if (await invite(p)) showToast(`Invite sent to ${p.name}`); };
  const favIds = new Set((favs ?? []).map((f) => f.id));
  const isFav = (p: Classmate) => favIds.has(p.id);
  const toggleFav = async (p: Classmate) => {
    const on = !isFav(p);
    setFavs((x) => on ? [...(x ?? []), { ...p, fav: true }].sort((m, n) => m.name.localeCompare(n.name)) : (x ?? []).filter((f) => f.id !== p.id));
    buzz();
    const r = await setInviteFavorite(p.id, on);
    if (r.error) { setErr(r.error); setFavs((x) => on ? (x ?? []).filter((f) => f.id !== p.id) : [...(x ?? []), p]); return; }
    showToast(on ? `${p.name} added to favorites` : `${p.name} removed from favorites`);
  };
  const open = (p: Classmate) => p.status === "ok" && !sent.includes(p.id);
  const ready = (favs ?? []).filter(open);
  const inviteAll = async () => {
    let n = 0;
    for (const p of ready) { if (!(await invite(p))) break; n++; }
    if (n) showToast(n === 1 ? `Invite sent to ${ready[0].name}` : `Invites sent to ${n} favorites`);
  };
  const typing = q.trim().length >= 2;
  const row = (p: Classmate) => {
    const done = sent.includes(p.id) || p.status === "invited";
    const starred = isFav(p);
    return (
      <li key={p.id} className="flex items-center gap-2 py-2" data-person={p.name}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/80 text-xs font-semibold text-white">{p.initials}</span>
        <span className="flex-1 min-w-0 truncate font-medium">{p.name}</span>
        <button type="button" onClick={() => toggleFav(p)} data-fav={starred ? "on" : "off"}
          aria-label={starred ? `Remove ${p.name} from favorites` : `Add ${p.name} to favorites`} aria-pressed={starred}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-ink/5">
          <Star size={20} className={starred ? "fill-amber-400 text-amber-500" : "text-muted"} />
        </button>
        {p.status === "booked" ? <span className="w-[84px] text-right text-sm text-emerald-700">Booked</span>
          : done ? <span className="inline-flex w-[84px] items-center justify-end gap-1 text-sm text-emerald-700"><Check size={16} />Invited</span>
          : <Button size="sm" className="h-10 w-[84px]" disabled={busy === p.id} onClick={() => inviteOne(p)}>{busy === p.id && <Loader2 size={14} className="animate-spin" />}Invite</Button>}
      </li>
    );
  };
  return (
    <Sheet open={!!c} onClose={close} title={c ? `Invite to ${c.name} · ${fmtTime(c.starts_at, tz)}` : "Invite a friend"}>
      <p className="text-sm text-muted mb-3">They&apos;ll get a notification and can book with one tap.</p>
      <label className="flex h-12 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3">
        <Search size={18} className="text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members by name" aria-label="Search members by name" data-testid="invite-search"
          className="h-full flex-1 bg-transparent text-base outline-none" />
        {searching && <Loader2 size={16} className="animate-spin text-muted" />}
        {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="grid h-9 w-9 place-items-center text-muted"><X size={16} /></button>}
      </label>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
      {typing ? (
        <>
          <ul className="mt-2 divide-y divide-line" data-invite-list>{people.map(row)}</ul>
          {!searching && !people.length && !err && <p className="mt-3 text-sm text-muted">No members match that name.</p>}
        </>
      ) : (
        <section className="mt-4" data-testid="invite-favorites">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Star size={16} className="fill-amber-400 text-amber-500" aria-hidden />Favorites</h3>
            {ready.length > 1 && <Button size="sm" variant="outline" className="h-10" disabled={!!busy} onClick={inviteAll} data-testid="invite-all-favs">{busy && <Loader2 size={14} className="animate-spin" />}Invite all {ready.length}</Button>}
          </div>
          {favs === null ? <p className="mt-2 text-sm text-muted"><Loader2 size={14} className="inline animate-spin" /> Loading…</p>
            : favs.length ? <ul className="mt-1 divide-y divide-line" data-invite-list>{favs.map(row)}</ul>
            : <p className="mt-2 text-sm text-muted">Search for someone and tap the star next to their name. They&apos;ll show up here next time, no searching.</p>}
        </section>
      )}
      <Button variant="ghost" size="lg" className="w-full mt-3" onClick={close}>Done</Button>
    </Sheet>
  );
}

/** Day chips: the last week, today and the bookable days, plus a date picker for anything older. Opens scrolled to the picked day. */
export function DayStrip({ days, day, today, oldest, newest, hrefFor }: {
  days: { d: string; href: string; top: string; num: string; month: string | null }[]; day: string; today: string; oldest: string; newest: string; hrefFor: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("[aria-selected=true]");
    if (box.current && el) box.current.scrollLeft = Math.max(0, el.offsetLeft - box.current.offsetLeft - 64);
  }, [day]);
  return (
    <div className="flex items-stretch gap-1.5 -mx-4 px-4">
      <label className="relative w-11 shrink-0 rounded-2xl border border-line bg-surface grid place-items-center text-muted cursor-pointer" title="Pick a date" data-testid="day-picker">
        <CalendarDays size={20} aria-hidden /><span className="sr-only">Pick a date</span>
        <input type="date" min={oldest} max={newest} value={day} className="absolute inset-0 opacity-0 cursor-pointer"
          onChange={(e) => { const v = e.target.value; if (v) { startNav(); router.push(hrefFor.replace("DAY", v)); } }} />
      </label>
      <div ref={box} className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label="Day" data-testid="day-strip">
        {days.map(({ d, href, top, num, month }) => (
          <Link key={d} href={href} role="tab" aria-selected={d === day} data-day={d} data-past={d < today || undefined}
            className={cn("w-[52px] shrink-0 rounded-2xl border py-2 text-center", d === day ? "bg-brand text-brand-fg border-brand" : d < today ? "bg-surface border-line text-muted" : "bg-surface border-line")}>
            <span className="block text-xs font-medium" title={month ?? undefined}>{top}</span>
            <span className="block text-lg font-bold leading-tight">{num}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
