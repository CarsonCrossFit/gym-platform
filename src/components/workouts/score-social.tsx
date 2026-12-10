"use client";
import { useState, useTransition } from "react";
import { MessageCircle, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toggleBump, addComment, deleteComment } from "@/lib/community-actions";
import type { BoardComment } from "./leaderboard";

/** Fist bump + comments under one leaderboard score. */
export function ScoreSocial({ scoreId, bumps, bumped, comments, mine, name }: { scoreId: string; bumps: number; bumped: boolean; comments: BoardComment[]; mine: boolean; name: string }) {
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
    <div className="pl-9 pb-2 -mt-1" data-social={scoreId}>
      <div className="flex items-center gap-3 text-sm">
        <button type="button" onClick={bump} disabled={pending || mine} aria-pressed={state.bumped} aria-label={mine ? "Fist bumps on your score" : `Fist bump ${name}`}
          className={cn("h-8 px-2.5 rounded-full border inline-flex items-center gap-1.5 transition", state.bumped ? "bg-brand-soft border-brand text-brand-strong" : "border-line text-muted hover:text-ink", mine && "opacity-80 cursor-default")}>
          <span aria-hidden>👊</span><span className="tabular-nums">{state.bumps || ""}</span>{!mine && <span>{state.bumped ? "Bumped" : "Bump"}</span>}
        </button>
        <button type="button" onClick={() => setOpen((o) => !o)} className="h-8 px-2 rounded-full inline-flex items-center gap-1.5 text-muted hover:text-ink" aria-expanded={open} aria-label={`Comments on ${name}'s score`}>
          <MessageCircle size={15} />{list.length || ""}
        </button>
      </div>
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
              className="flex-1 h-9 rounded-lg border border-line bg-surface px-3 text-sm" />
            <button type="button" disabled={pending || !text.trim()} onClick={send} className="h-9 w-9 grid place-items-center rounded-lg bg-brand text-brand-fg disabled:opacity-40" aria-label="Send comment"><Send size={15} /></button>
          </div>
        </div>
      )}
      {err && <p className="text-xs text-red-600 mt-1" role="alert">{err}</p>}
    </div>
  );
}
