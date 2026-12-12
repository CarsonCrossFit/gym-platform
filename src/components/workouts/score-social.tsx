"use client";
import { useState, useTransition } from "react";
import { Loader2, MessageCircle, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toggleBump, addComment, deleteComment } from "@/lib/community-actions";
import type { BoardComment } from "./leaderboard";

/** One leaderboard row (children) with its fist bump + comment buttons at the end of the same line; comments open below. */
export function ScoreSocial({ scoreId, bumps, bumped, comments, mine, name, rowClass, children }: { scoreId: string; bumps: number; bumped: boolean; comments: BoardComment[]; mine: boolean; name: string; rowClass?: string; children?: React.ReactNode }) {
  const [state, setState] = useState({ bumps, bumped });
  const [list, setList] = useState(comments);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bump = () => {
    const next = { bumps: state.bumps + (state.bumped ? -1 : 1), bumped: !state.bumped };
    setState(next);
    start(async () => { const r = await toggleBump(scoreId, next.bumped); if (r.error) { setState(state); setErr(r.error); } });
  };
  const send = () => start(async () => {
    const r = await addComment(scoreId, text);
    if (r.error) return setErr(r.error);
    setErr(null); setText("");
    if (r.comment) setList((l) => [...l, r.comment!]);
  });
  return (
    <div data-social={scoreId}>
      <div className={rowClass}>
        {children}
        <button type="button" onClick={bump} disabled={pending || mine} aria-pressed={state.bumped} aria-label={mine ? "Fist bumps on your score" : `Fist bump ${name}`}
          data-bump className={cn("h-9 min-w-9 shrink-0 px-1.5 rounded-full inline-flex items-center justify-center gap-1 text-sm transition", state.bumped ? "bg-brand-soft text-brand-strong ring-1 ring-brand" : "text-muted hover:text-ink", mine && "cursor-default", mine && !state.bumps && "opacity-40")}>
          <span aria-hidden className={cn(!state.bumped && !mine && "grayscale-[60%]")}>👊</span>{state.bumps > 0 && <span className="tabular-nums">{state.bumps}</span>}
        </button>
        <button type="button" onClick={() => setOpen((o) => !o)} data-comments className={cn("h-9 min-w-9 shrink-0 px-1.5 rounded-full inline-flex items-center justify-center gap-1 text-sm hover:text-ink", open ? "text-ink bg-ink/5" : "text-muted")} aria-expanded={open} aria-label={`Comments on ${name}'s score${list.length ? ` (${list.length})` : ""}`}>
          <MessageCircle size={16} />{list.length > 0 && <span className="tabular-nums">{list.length}</span>}
        </button>
      </div>
      <div className="pb-1">
      {open && (
        <div className="mt-2 space-y-1.5">
          {list.map((c) => (
            <div key={c.id} className="text-sm flex items-start gap-2">
              <span><span className="font-semibold">{c.name}</span> {c.body}</span>
              {c.mine && <button type="button" className="ml-auto text-muted hover:text-red-600 p-1" aria-label="Delete comment" onClick={() => start(async () => { const r = await deleteComment(c.id); if (!r.error) setList((l) => l.filter((x) => x.id !== c.id)); })}><Trash2 size={13} /></button>}
            </div>
          ))}
          <div className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder={mine ? "Add a note" : `Cheer on ${name}`} aria-label="Comment"
              onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) { e.preventDefault(); send(); } }}
              className="min-w-0 flex-1 h-10 rounded-lg border border-line bg-surface px-3 text-base" />
            <button type="button" disabled={pending || !text.trim()} onClick={send} className="h-10 w-10 shrink-0 grid place-items-center rounded-lg bg-brand text-brand-fg disabled:opacity-40" aria-label="Send comment">{pending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}</button>
          </div>
        </div>
      )}
      {err && <p className="text-xs text-red-600 mt-1" role="alert">{err}</p>}
      </div>
    </div>
  );
}
