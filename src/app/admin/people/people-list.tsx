"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "@/components/link";
import { Avatar, Badge, RiskDot, statusTone } from "@/components/ui";
import { STATUS_LABEL, type PersonStatus } from "@/lib/types";
import type { PeopleFilters, PersonRow } from "@/lib/people-query";
import { loadMorePeople } from "./actions";
import { Baby, Loader2 } from "lucide-react";

const LIVE = ["active", "past_due", "trial"];
type Saved = { rows: PersonRow[]; offset: number; total: number; ranOut: boolean; y: number };
const noSub = () => () => {};
const keyOf = (f: PeopleFilters) => `gymos-people:${new URLSearchParams(f as Record<string, string>)}`;

/**
 * The People list. It starts with the first rows and loads the next ones as you scroll near the bottom, so there's no
 * Page 2. How many are on screen goes in the address (?n=), so Back from someone's profile lands in the same spot.
 */
export function PeopleList({ initial, total, filters }: { initial: PersonRow[]; total: number; filters: PeopleFilters }) {
  // Back from someone's profile: put back exactly the rows that were on screen (saved when the row was tapped).
  // Only when the address still carries the same ?n=, so opening People fresh always shows fresh data.
  const key = keyOf(filters);
  const raw = useSyncExternalStore(noSub, () => sessionStorage.getItem(key), () => null);
  const back = useMemo<Saved | null>(() => {
    try {
      const v = raw ? (JSON.parse(raw) as Saved) : null;
      const n = typeof window === "undefined" ? null : new URL(window.location.href).searchParams.get("n");
      return v && n && Number(n) === v.offset && v.rows.length > initial.length ? v : null;
    } catch { return null; }
  }, [raw, key, initial.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [start] = useState(() => back);
  const [rows, setRows] = useState(start?.rows ?? initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ranOut, setRanOut] = useState(start?.ranOut ?? false);
  const [offset, setOffset] = useState(start?.offset ?? initial.length);
  const end = useRef<HTMLDivElement>(null);
  // offset = how many rows the server has handed over (rows can be fewer if someone showed up twice)
  const state = useRef({ busy: false, rows: start?.rows ?? initial, offset: start?.offset ?? initial.length, total, filters, ranOut: start?.ranOut ?? false });
  useEffect(() => { if (start) requestAnimationFrame(() => window.scrollTo(0, start.y)); }, [start]);
  const remember = () => {
    const c = state.current;
    try { sessionStorage.setItem(key, JSON.stringify({ rows: c.rows, offset: c.offset, total: c.total, ranOut: c.ranOut, y: window.scrollY } satisfies Saved)); } catch { /* storage full: Back just starts at the top */ }
  };
  useEffect(() => { Object.assign(state.current, { rows, total, filters, ranOut }); }); // same object: a load in flight keeps its busy flag
  const done = ranOut || offset >= total;

  const more = async () => {
    const s = state.current;
    if (s.busy || s.ranOut || s.offset >= s.total) return;
    s.busy = true; setBusy(true); setErr(null);
    try {
      const r = await loadMorePeople(s.filters, s.offset);
      if ("error" in r) { setErr(r.error); return; }
      if (!r.rows.length) { setRanOut(true); s.ranOut = true; return; } // the list got shorter meanwhile: stop asking
      s.offset += r.rows.length;
      setOffset(s.offset);
      const seen = new Set(s.rows.map((x) => x.id));
      const add = r.rows.filter((x) => !seen.has(x.id));
      const next = [...s.rows, ...add];
      s.rows = next;
      setRows(next);
      // remember how far down we are, without reloading the page
      const u = new URL(window.location.href);
      u.searchParams.set("n", String(s.offset));
      u.searchParams.delete("page");
      window.history.replaceState(window.history.state, "", u.toString());
    } catch {
      setErr("Couldn't load more. Check the connection and try again.");
    } finally { s.busy = false; setBusy(false); }
  };
  const moreRef = useRef(more);
  useEffect(() => { moreRef.current = more; });

  // start loading a screen before the bottom comes into view
  useEffect(() => {
    const el = end.current;
    if (!el || done) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void moreRef.current(); }, { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [done, offset]);

  const status = (p: PersonRow) => (
    <span className="flex items-center gap-2">
      {LIVE.includes(p.status) && <RiskDot risk={p.risk} />}
      <Badge tone={statusTone[p.status]}>{STATUS_LABEL[p.status as PersonStatus] ?? p.status}</Badge>
    </span>
  );

  return (
    <>
      {/* desktop table */}
      <table className="hidden md:table w-full text-sm" data-testid="people-table">
        <thead className="text-left text-xs text-muted bg-bg/60">
          <tr>
            <th className="px-5 py-3 font-medium">Name</th>
            <th className="px-3 py-3 font-medium">Status</th>
            <th className="px-3 py-3 font-medium">Plan</th>
            <th className="px-3 py-3 font-medium">Last visit</th>
            <th className="px-3 py-3 font-medium">Contact</th>
            <th className="px-3 py-3 font-medium">Tags</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((p) => (
            <tr key={p.id} className="hover:bg-bg/60 group" data-person-row={p.id}>
              <td className="px-5 py-3">
                <Link href={`/admin/people/${p.id}`} onClick={remember} className="flex items-center gap-3">
                  <Avatar name={p.fullName} src={p.photo} size={34} />
                  <span className="min-w-0">
                    <span className="font-medium group-hover:text-brand-strong flex items-center gap-2">
                      {p.name}
                      {p.child && <Baby size={14} className="text-muted" aria-label="Child" />}
                    </span>
                    {p.age !== null && p.age < 18 && <span className="text-xs text-muted">Age {p.age}</span>}
                  </span>
                </Link>
              </td>
              <td className="px-3 py-3">{status(p)}</td>
              <td className="px-3 py-3 text-muted">{p.plan ?? "—"}</td>
              <td className="px-3 py-3 text-muted">{p.lastVisit}</td>
              <td className="px-3 py-3 text-muted"><span className="block truncate max-w-56">{p.contact ?? "—"}</span></td>
              <td className="px-3 py-3"><span className="flex flex-wrap gap-1">{p.tags.map((t) => <Badge key={t}>{t}</Badge>)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* phone list */}
      <ul className="md:hidden divide-y divide-line" data-testid="people-phone-list">
        {rows.map((p) => (
          <li key={p.id} data-person-row={p.id}>
            <Link href={`/admin/people/${p.id}`} onClick={remember} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
              <Avatar name={p.fullName} src={p.photo} />
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{p.name}</p>
                <p className="text-xs text-muted truncate">{p.plan ?? "No plan"} · {p.lastVisit}</p>
              </div>
              {status(p)}
            </Link>
          </li>
        ))}
      </ul>
      <div ref={end} className="border-t border-line px-5 py-3 text-sm text-muted flex items-center justify-center gap-2 min-h-12" data-testid="people-end" data-done={done ? "1" : "0"}>
        {err ? (
          <><span className="text-red-700">{err}</span><button type="button" onClick={() => void more()} className="underline min-h-10 px-2">Try again</button></>
        ) : done ? (
          <span>{total === 1 ? "1 person" : `All ${total} shown`}</span>
        ) : (
          <button type="button" onClick={() => void more()} disabled={busy} className="inline-flex items-center gap-2 min-h-10 px-3 rounded-lg hover:bg-subtle" data-testid="people-more">
            {busy && <Loader2 size={14} className="animate-spin" />}{busy ? "Loading more…" : `Showing ${rows.length} of ${total}. Load more`}
          </button>
        )}
      </div>
    </>
  );
}
