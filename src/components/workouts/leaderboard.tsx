import { supabaseServer } from "@/lib/supabase/server";
import { Avatar, Badge } from "@/components/ui";
import { cn } from "@/lib/utils";
import { Trophy } from "lucide-react";
import { ScoreSocial } from "./score-social";
import { DEFAULT_LEVEL_NAMES, type LevelNames } from "@/lib/workouts";

export type BoardComment = { id: string; parent_id?: string | null; name: string; body: string; mine: boolean; likes?: number; liked?: boolean };
export type Board = {
  id: string; person_id: string; name: string; photo: string | null; display: string; division: string; is_pr: boolean; note: string | null; me: boolean;
  bumps: number; bumped: boolean; comments: BoardComment[];
}[];

export async function getBoard(workoutId: string, section: number, sessionId?: string | null) {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("workout_leaderboard", { p_workout: workoutId, p_section: section, p_session: sessionId ?? null });
  return (data ?? []) as Board;
}


/** Ranked scores, Rx first, then scaled, then foundations. First name + last initial only. */
export async function Leaderboard({ workoutId, section, sessionId, big, social, names, levels = true }: { workoutId: string; section: number; sessionId?: string | null; big?: boolean; social?: boolean; names?: LevelNames; levels?: boolean }) {
  const rows = await getBoard(workoutId, section, sessionId);
  return <BoardList rows={rows} big={big} social={social} names={names} levels={levels} />;
}

/** Ranked scores. With `social`, each score gets a fist bump button and comments; the TV just shows the bump count. */
export function BoardList({ rows: all, big, social, names = DEFAULT_LEVEL_NAMES, levels = true }: { rows: Board; big?: boolean; social?: boolean; names?: LevelNames; levels?: boolean }) {
  if (!all.length) return <p className={cn("text-muted", big ? "text-[1.5em]" : "text-sm")}>No scores yet.</p>;
  // a lift has no levels: one list, heaviest first
  const rows = levels ? all : [...all].sort((a, b) => (parseFloat(b.display) || 0) - (parseFloat(a.display) || 0));
  const ranked = rows.map((r, i) => ({ r, header: levels && (i === 0 || rows[i - 1].division !== r.division), first: i === 0 }))
    .map((x, i, list) => ({ ...x, rank: !levels ? i + 1 : x.header ? 1 : list.slice(0, i).reverse().findIndex((y) => y.header) + 2 }));
  return (
    <ol className={cn("divide-y divide-line", big && "text-[1.5em]")} aria-label="Leaderboard">
      {ranked.map(({ r, header, rank }, idx) => {
        return (
          <li key={r.id ?? r.person_id} className={cn(header && idx > 0 && "pt-1")}>
            {header && <div className={cn("text-xs font-bold text-muted pb-1", idx > 0 && "pt-2", big && "text-[0.65em]")}>{names[r.division as keyof LevelNames] ?? r.division}</div>}
            {(() => {
              const row = cn("flex items-center gap-2 max-[400px]:gap-1.5 py-2", r.me && "bg-brand-soft -mx-2 px-2 rounded-lg");
              const inner = (
                <>
                  <span className={cn("w-[1.5em] shrink-0 text-right tabular-nums font-semibold", rank === 1 && "text-amber-600")}>{rank}</span>
                  <span className={cn(!big && "max-[359px]:hidden", "shrink-0")}><Avatar name={r.name} src={r.photo} size={big ? 44 : 28} /></span>
                  <span className="flex-1 min-w-0"><span className={cn("block", big ? "truncate" : "break-words leading-tight line-clamp-2")} data-board-name>{r.name}{r.me && <span className={cn("text-muted text-sm", social && "max-[480px]:sr-only")}> (you)</span>}</span>{r.note && !big && <span className="block truncate text-xs text-muted" data-score-note>{r.note}</span>}</span>
                  {r.is_pr && <Badge tone="yellow" className={cn("shrink-0", big && "text-[0.75em]")}><Trophy size={big ? 18 : 12} /><span className={cn(social && "max-[480px]:sr-only")}>PR</span></Badge>}
                  <span className="shrink-0 font-semibold tabular-nums whitespace-nowrap">{big ? r.display : shortScore(r.display)}</span>
                  {!social && r.bumps > 0 && <span className={cn("shrink-0 tabular-nums text-muted", big ? "text-[0.7em]" : "text-xs")} aria-label={`${r.bumps} fist bumps`}>👊 {r.bumps}</span>}
                </>
              );
              return social
                ? <ScoreSocial scoreId={r.id} bumps={r.bumps} bumped={r.bumped} comments={r.comments} mine={r.me} name={r.name.split(" ")[0]} rowClass={row}>{inner}</ScoreSocial>
                : <div className={row}>{inner}</div>;
            })()}
          </li>
        );
      })}
    </ol>
  );
}

/** Tighter score text for phone rows, so the name gets the room ("Capped: 4 + 12" -> "CAP 4+12"). */
export function shortScore(d: string) {
  return d.replace(/^Capped: /, "CAP ").replace(/ \+ /, "+").replace(/ rounds$/, " rds");
}
