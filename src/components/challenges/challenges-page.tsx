import Link from "@/components/link";
import type { GymContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Badge, ButtonLink, Card, CardHeader, Empty } from "@/components/ui";
import { localDate, fmtYmd } from "@/lib/time";
import { CH_COLS, chStatus, pointsRule, standings, type Challenge } from "@/lib/challenges";
import { StandingsList } from "./standings";
import { ChallengeForm, ChallengeRowActions, BonusForm } from "./challenge-form";
import { Trophy, Tv, Users } from "lucide-react";

/** Staff: create challenges, see standings, add bonus points. */
export async function ChallengesPage({ ctx, base, sp }: { ctx: GymContext; base: string; sp: { edit?: string; view?: string } }) {
  const supabase = await supabaseServer();
  const today = localDate(new Date(), ctx.settings.contact.timezone || "America/Los_Angeles");
  const { data } = await supabase.from("challenges").select(CH_COLS).eq("gym_id", ctx.gymId).order("ends_on", { ascending: false }).limit(50);
  const list = (data ?? []) as Challenge[];
  const editing = sp.edit ? list.find((c) => c.id === sp.edit) ?? null : null;
  const viewing = list.find((c) => c.id === sp.view) ?? list.find((c) => chStatus(c, today).label === "On now") ?? null;
  const rows = viewing ? await standings(viewing.id) : [];
  const { data: ppl } = viewing ? await supabase.from("people").select("id, first_name, last_name").eq("gym_id", ctx.gymId).is("archived_at", null).in("status", ["active", "trial", "past_due", "frozen"]).order("first_name").limit(1000) : { data: [] };
  const fmt = (d: string) => fmtYmd(d, { month: "short", day: "numeric" });
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_420px] items-start">
      <div className="space-y-4">
        <Card className="p-0 overflow-hidden">
          <div className="border-b border-line"><CardHeader title="Challenges" subtitle="Members earn points for coming to class, logging scores and hitting PRs." /></div>
          {!list.length ? <Empty icon={<Trophy />} title="No challenges yet" body="Start one like a holiday challenge: most classes between now and New Year wins." /> : (
            <ul className="divide-y divide-line" data-testid="challenge-list">
              {list.map((c) => {
                const st = chStatus(c, today);
                return (
                  <li key={c.id} className="p-4 flex flex-wrap items-start gap-3" data-challenge={c.name}>
                    <div className="flex-1 min-w-56">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`${base}?view=${c.id}`} className="font-semibold hover:underline">{c.name}</Link>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {c.everyone && <Badge><Users size={12} />Everyone</Badge>}
                        {c.show_tv && <Badge><Tv size={12} />TV</Badge>}
                      </div>
                      <div className="text-xs text-muted mt-1">{fmt(c.starts_on)} – {fmt(c.ends_on)} · {pointsRule(c)}</div>
                    </div>
                    <ButtonLink href={`${base}?edit=${c.id}`} size="sm" variant="ghost">Edit</ButtonLink>
                    <ChallengeRowActions id={c.id} visible={c.is_visible} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {viewing && (
          <Card className="p-0">
            <CardHeader title={`Standings: ${viewing.name}`} subtitle={pointsRule(viewing)} />
            <div className="px-5 pb-4 space-y-4">
              <StandingsList rows={rows} detail />
              <div className="border-t border-line pt-3"><h3 className="text-sm font-semibold mb-2">Bonus points</h3>
                <BonusForm challengeId={viewing.id} people={(ppl ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))} /></div>
            </div>
          </Card>
        )}
      </div>
      <Card className="p-0">
        <CardHeader title={editing ? "Edit challenge" : "New challenge"} action={editing ? <ButtonLink href={base} size="sm" variant="ghost">New instead</ButtonLink> : undefined} />
        <div className="px-5 pb-5"><ChallengeForm c={editing} today={today} back={base} /></div>
      </Card>
    </div>
  );
}
