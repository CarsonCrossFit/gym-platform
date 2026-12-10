import { Avatar } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Standing } from "@/lib/challenges";

/** Challenge standings, most points first. `big` for the TV. */
export function StandingsList({ rows, limit, big, detail }: { rows: Standing[]; limit?: number; big?: boolean; detail?: boolean }) {
  if (!rows.length) return <p className={cn("text-muted", big ? "text-[1em]" : "text-sm")}>No one has joined yet.</p>;
  const shown = limit ? rows.slice(0, limit) : rows;
  const ranks = shown.map((r) => rows.filter((x) => x.points > r.points).length + 1); // ties share a rank
  return (
    <ol className="divide-y divide-line" aria-label="Challenge standings" data-testid="standings">
      {shown.map((r, i) => {
        const rank = ranks[i];
        return (
          <li key={r.person_id} className={cn("flex items-center gap-3 py-2", r.me && "bg-brand-soft -mx-2 px-2 rounded-lg")} data-standing={r.name}>
            <span className={cn("w-[1.6em] text-right tabular-nums font-semibold", rank === 1 && "text-amber-600")}>{rank}</span>
            <Avatar name={r.name} src={r.photo} size={big ? 40 : 28} />
            <span className="flex-1 min-w-0">
              <span className="block truncate">{r.name}{r.me && <span className="text-muted text-sm"> (you)</span>}</span>
              {detail && <span className="block text-xs text-muted">{r.checkins} classes · {r.scores} scores · {r.prs} PRs{r.bonus ? ` · ${r.bonus > 0 ? "+" : ""}${r.bonus} bonus` : ""}</span>}
            </span>
            <span className="font-bold tabular-nums">{r.points}<span className="text-muted font-normal text-[0.75em]"> pts</span></span>
          </li>
        );
      })}
    </ol>
  );
}
