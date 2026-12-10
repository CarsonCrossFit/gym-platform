import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Badge, Card } from "@/components/ui";
import { localDate, fmtYmd, addDays } from "@/lib/time";
import { CH_COLS, chStatus, pointsRule, standings, type Challenge } from "@/lib/challenges";
import { StandingsList } from "@/components/challenges/standings";
import { JoinButton } from "./join-button";

export const metadata = { title: "Challenges" };

/** Member: running and upcoming challenges, join/leave, live standings. */
export default async function ChallengesPage() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const today = localDate(new Date(), ctx.settings.contact.timezone || "America/Los_Angeles");
  const { family } = await myFamily(ctx);
  const { data } = await supabase.from("challenges").select(CH_COLS).eq("gym_id", ctx.gymId).eq("is_visible", true).gte("ends_on", addDays(today, -14)).order("starts_on");
  const list = (data ?? []) as Challenge[];
  const ids = family.map((f) => f.id);
  const { data: mem } = ids.length && list.length ? await supabase.from("challenge_members").select("challenge_id, person_id").in("person_id", ids).in("challenge_id", list.map((c) => c.id)) : { data: [] };
  const joined = new Set((mem ?? []).map((m) => `${m.challenge_id}:${m.person_id}`));
  const boards = await Promise.all(list.map((c) => standings(c.id)));
  const fmt = (d: string) => fmtYmd(d, { month: "short", day: "numeric" });
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black tracking-tight">Challenges</h1>
      {!list.length && <Card className="p-6 text-center text-sm text-muted">No challenges right now. Your coaches will post the next one here.</Card>}
      {list.map((c, i) => {
        const st = chStatus(c, today);
        const rows = boards[i];
        const mine = rows.find((r) => r.me);
        return (
          <Card key={c.id} className="p-4 space-y-3" data-member-challenge={c.name}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-lg flex-1">{c.name}</h2>
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            {c.description && <p className="text-sm whitespace-pre-line">{c.description}</p>}
            <p className="text-xs text-muted">{fmt(c.starts_on)} – {fmt(c.ends_on)} · {pointsRule(c)}</p>
            {mine && <p className="text-sm font-semibold">You&apos;re #{rows.filter((r) => r.points > mine.points).length + 1} with {mine.points} point{mine.points === 1 ? "" : "s"}.</p>}
            {!c.everyone && st.label !== "Finished" && (
              <div className="flex flex-wrap gap-2">
                {family.map((f) => <JoinButton key={f.id} challengeId={c.id} personId={f.id} joined={joined.has(`${c.id}:${f.id}`)} label={family.length > 1 ? (f.isMe ? "me" : f.first_name) : undefined} />)}
              </div>
            )}
            {c.everyone && <p className="text-sm text-muted">Everyone&apos;s in. Just come to class.</p>}
            <StandingsList rows={rows} limit={10} detail />
            {rows.length > 10 && <p className="text-xs text-muted">Top 10{mine && rows.indexOf(mine) >= 10 ? " and you" : ""} of {rows.length}.</p>}
          </Card>
        );
      })}
    </div>
  );
}
