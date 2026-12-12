"use client";
import { Fragment, useRef, useState, useTransition } from "react";
import { Heart, Loader2, MessageCircle, Send, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toggleBump, addComment, deleteComment, toggleCommentLike } from "@/lib/community-actions";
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
  const [sending, startSend] = useTransition();
  const [replyTo, setReplyTo] = useState<BoardComment | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const send = () => startSend(async () => {
    const r = await addComment(scoreId, text, replyTo ? (replyTo.parent_id ?? replyTo.id) : null);
    if (r.error) return setErr(r.error);
    setErr(null); setText(""); setReplyTo(null);
    if (r.comment) setList((l) => [...l, r.comment!]);
  });
  const like = (c: BoardComment) => {
    const on = !c.liked;
    const flip = (l: BoardComment[], v: boolean) => l.map((x) => x.id === c.id ? { ...x, liked: v, likes: Math.max(0, (x.likes ?? 0) + (v ? 1 : -1)) } : x);
    setList((l) => flip(l, on));
    toggleCommentLike(c.id, on).then((r) => { if (r.error) { setErr(r.error); setList((l) => flip(l, !on)); } });
  };
  const remove = (c: BoardComment) => start(async () => {
    const r = await deleteComment(c.id);
    if (!r.error) setList((l) => l.filter((x) => x.id !== c.id && x.parent_id !== c.id));
  });
  const reply = (c: BoardComment) => { setReplyTo(c); setOpen(true); window.setTimeout(() => box.current?.focus(), 0); };
  const tops = list.filter((c) => !c.parent_id || !list.some((p) => p.id === c.parent_id));
  const repliesOf = (c: BoardComment) => list.filter((x) => x.parent_id === c.id);
  const item = (c: BoardComment) => (
    <div key={c.id} className="py-1" data-comment={c.id}>
      <p className="text-sm break-words"><span className="font-semibold">{c.name}</span> {c.body}</p>
      <div className="-my-1.5 -ml-2 flex items-center text-xs text-muted">
        <button type="button" onClick={() => like(c)} aria-pressed={!!c.liked} aria-label={`${c.liked ? "Unlike" : "Like"} ${c.name}'s comment`} data-like
          className={cn("px-2 inline-flex items-center gap-1 rounded-full", c.liked ? "text-red-500" : "hover:text-ink")}>
          <Heart size={14} className={cn(c.liked && "fill-current")} />{(c.likes ?? 0) > 0 && <span className="tabular-nums">{c.likes}</span>}
        </button>
        <button type="button" onClick={() => reply(c)} className="px-2 font-semibold hover:text-ink" data-reply>Reply</button>
        {c.mine && <button type="button" className="ml-auto px-2 hover:text-red-600" aria-label="Delete comment" onClick={() => remove(c)}><Trash2 size={14} /></button>}
      </div>
    </div>
  );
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
        <div className="mt-1" data-comment-list>
          {tops.map((c) => (
            <Fragment key={c.id}>
              {item(c)}
              {repliesOf(c).length > 0 && <div className="ml-3 border-l-2 border-line pl-3">{repliesOf(c).map(item)}</div>}
            </Fragment>
          ))}
          {replyTo && (
            <div className="mt-1 flex items-center justify-between text-xs text-muted" data-replying>
              <span>Replying to <span className="font-semibold text-ink">{replyTo.name}</span></span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="-my-2 inline-flex items-center gap-1 px-2 hover:text-ink"><X size={14} />Cancel</button>
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <input ref={box} value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder={replyTo ? `Reply to ${replyTo.name.split(" ")[0]}` : mine ? "Add a note" : `Cheer on ${name}`} aria-label="Comment"
              onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) { e.preventDefault(); send(); } }}
              className="min-w-0 flex-1 h-10 rounded-lg border border-line bg-surface px-3 text-base" />
            <button type="button" disabled={sending || !text.trim()} onClick={send} className="h-10 w-10 shrink-0 grid place-items-center rounded-lg bg-brand text-brand-fg disabled:opacity-40" aria-label="Send comment">{sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}</button>
          </div>
        </div>
      )}
      {err && <p className="text-xs text-red-600 mt-1" role="alert">{err}</p>}
      </div>
    </div>
  );
}
