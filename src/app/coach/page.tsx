import Link from "next/link";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Avatar, Badge, RiskDot } from "@/components/ui";
import { relDays } from "@/lib/utils";
import { memberFlags } from "@/lib/flags";
import { CalendarClock, ChevronRight } from "lucide-react";

export default async function CoachToday() {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { data: me } = ctx.personId ? await supabase.from("people").select("first_name").eq("id", ctx.personId).single() : { data: null };
  const [{ data: atRisk }, { data: newbies }] = await Promise.all([
    supabase.from("people").select("id, first_name, last_name, photo_url, risk, last_visit_at, status, birthday, joined_on, injury_note").eq("gym_id", ctx.gymId).in("risk", ["yellow", "red"]).in("status", ["active", "trial", "past_due"]).is("archived_at", null).order("last_visit_at").limit(10),
    supabase.from("people").select("id, first_name, last_name, photo_url, risk, last_visit_at, status, birthday, joined_on, injury_note").eq("gym_id", ctx.gymId).gte("joined_on", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)).is("archived_at", null).limit(10),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: ctx.settings.contact.timezone || "America/Los_Angeles" })}</p>
        <h1 className="text-2xl font-bold tracking-tight">Hey {me?.first_name ?? "coach"} 👋</h1>
      </div>
      <Card className="p-5 flex gap-4 items-start">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-strong"><CalendarClock size={20} /></div>
        <div>
          <p className="font-semibold">Your classes show here soon</p>
          <p className="text-sm text-muted">Rosters with photos, flags and one-tap check-in arrive with the schedule (next phase). For now, use Members to look anyone up.</p>
        </div>
      </Card>
      <Section title="Reach out to" subtitle="Members who've slipped. A quick text goes a long way." people={atRisk ?? []} />
      <Section title="New members (first 30 days)" subtitle="Say hi by name and check how they're settling in." people={newbies ?? []} />
    </div>
  );
}

type P = { id: string; first_name: string; last_name: string; photo_url: string | null; risk: string; last_visit_at: string | null; status: string; birthday: string | null; joined_on: string | null; injury_note: string | null };

function Section({ title, subtitle, people }: { title: string; subtitle: string; people: P[] }) {
  return (
    <section>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-muted mb-2">{subtitle}</p>
      <Card>
        {people.length === 0 ? <p className="p-4 text-sm text-muted">Nobody right now.</p> : (
          <ul className="divide-y divide-line">
            {people.map((p) => (
              <li key={p.id}>
                <Link href={`/coach/members/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
                  <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={42} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium flex items-center gap-2">{["active", "trial", "past_due"].includes(p.status) && <RiskDot risk={p.risk} />}{p.first_name} {p.last_name}</p>
                    <p className="text-xs text-muted">Last visit {relDays(p.last_visit_at).toLowerCase()}</p>
                    <div className="mt-1 flex flex-wrap gap-1">{memberFlags(p).slice(0, 3).map((f) => <Badge key={f.label} tone={f.tone}>{f.label}</Badge>)}</div>
                  </div>
                  <ChevronRight size={18} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
