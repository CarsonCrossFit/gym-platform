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
export async function Leaderboard({ workoutId, section, sessionId, big, social, names }: { workoutId: string; section: number; sessionId?: string | null; big?: boolean; social?: boolean; names?: LevelNames }) {
  const rows = await getBoard(workoutId, section, sessionId);
  return <BoardList rows={rows} big={big} social={social} names={names} />;
}

/** Ranked scores. With `social`, each score gets a fist bump button and comments; the TV just shows the bump count. */
export function BoardList({ rows, big, social, names = DEFAULT_LEVEL_NAMES }: { rows: Board; big?: boolean; social?: boolean; names?: LevelNames }) {
  if (!rows.length) return <p className={cn("text-muted", big ? "text-[1.5em]" : "text-sm")}>No scores yet.</p>;
  const ranked = rows.map((r, i) => ({ r, header: i === 0 || rows[i - 1].division !== r.division }))
    .map((x, i, all) => ({ ...x, rank: x.header ? 1 : all.slice(0, i).reverse().findIndex((y) => y.header) + 2 }));
  return (
    <ol className={cn("divide-y divide-line", big && "text-[1.5em]")} aria-label="Leaderboard">
      {ranked.map(({ r, header, rank }, idx) => {
        return (
          <li key={r.person_id} className={cn(header && idx > 0 && "pt-1")}>
            {header && <div className={cn("text-xs font-bold text-muted pb-1", idx > 0 && "pt-2", big && "text-[0.65em]")}>{names[r.division as keyof LevelNames] ?? r.division}</div>}
            {(() => {
              const row = cn("flex items-center gap-2 py-2", r.me && "bg-brand-soft -mx-2 px-2 rounded-lg");
              const inner = (
                <>
                  <span className={cn("w-[1.5em] shrink-0 text-right tabular-nums font-semibold", rank === 1 && "text-amber-600")}>{rank}</span>
                  <Avatar name={r.name} src={r.photo} size={big ? 44 : 28} />
                  <span className="flex-1 min-w-0 truncate">{r.name}{r.me && <span className={cn("text-muted text-sm", social && "max-[480px]:sr-only")}> (you)</span>}</span>
                  {r.is_pr && <Badge tone="yellow" className={cn("shrink-0", big && "text-[0.75em]")}><Trophy size={big ? 18 : 12} /><span className={cn(social && "max-[480px]:sr-only")}>PR</span></Badge>}
                  <span className="shrink-0 font-semibold tabular-nums">{r.display}</span>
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
