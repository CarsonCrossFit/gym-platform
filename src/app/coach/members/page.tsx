import Link from "@/components/link";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Avatar, Badge, RiskDot } from "@/components/ui";
import { relDays } from "@/lib/utils";
import { memberFlags } from "@/lib/flags";
import { Search } from "lucide-react";
import { ShowMore } from "@/components/show-more";

export default async function CoachMembers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireContext(STAFF);
  const { q } = await searchParams;
  const supabase = await supabaseServer();
  let query = supabase.from("people").select("id, first_name, last_name, preferred_name, photo_url, risk, last_visit_at, status, birthday, joined_on, injury_note")
    .eq("gym_id", ctx.gymId).in("status", ["active", "trial", "past_due", "frozen"]).is("archived_at", null).not("tags", "cs", "{staff}").order("first_name").limit(200);
  if (q?.trim()) { const s = q.replace(/[%,()]/g, " ").trim(); query = query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,preferred_name.ilike.%${s}%`); }
  const { data: people } = await query;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight flex-1">Members</h1>
        <Link href="/coach/tests" className="h-10 px-3 rounded-lg border border-line bg-surface text-sm font-semibold inline-flex items-center">Athlete tests</Link>
      </div>
      <form className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input name="q" defaultValue={q} placeholder="Search by name" className="w-full h-12 rounded-lg border border-line bg-surface pl-11 pr-4 text-[16px] focus:outline-none focus:ring-4 ring-brand focus:border-brand" />
      </form>
      <Card>
        <ShowMore className="divide-y divide-line" first={12} step={25} noun="people">
          {(people ?? []).map((p) => (
            <li key={p.id}>
              <Link href={`/coach/members/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
                <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={42} />
                <div className="flex-1 min-w-0">
                  <p className="font-medium flex items-center gap-2">{p.preferred_name || p.first_name} {p.last_name}{["active", "trial", "past_due"].includes(p.status) && <RiskDot risk={p.risk} />}</p>
                  <p className="text-xs text-muted">Last visit {relDays(p.last_visit_at).toLowerCase()}</p>
                </div>
                <div className="flex flex-wrap justify-end gap-1 max-w-[45%]">{memberFlags(p).slice(0, 2).map((f) => <Badge key={f.label} tone={f.tone}>{f.label}</Badge>)}</div>
              </Link>
            </li>
          ))}
          {!people?.length && <li className="p-4 text-sm text-muted">No one found.</li>}
        </ShowMore>
      </Card>
    </div>
  );
}
