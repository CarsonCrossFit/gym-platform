import Link from "@/components/link";
import { requireContext, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Avatar, Badge } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { ageFrom, cn } from "@/lib/utils";
import { localDate, addDays } from "@/lib/time";
import { testsFor } from "@/lib/youth";
import { AthleteReport, type TestRow } from "@/components/youth/athlete-report";
import { TestEntry, ShareReport } from "@/components/youth/test-entry";

export const metadata = { title: "Athlete tests" };

/** Youth athletes: enter test-day results and share the parent report. */
export default async function TestsPage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  const ctx = await requireContext(STAFF);
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const today = localDate(new Date(), tz);
  // youth athletes: under 19, or booked into a youth class lately, or already tested
  const [{ data: young }, { data: booked }, { data: tested }] = await Promise.all([
    supabase.from("people").select("id, first_name, last_name, birthday, photo_url").eq("gym_id", ctx.gymId).is("archived_at", null).gte("birthday", `${Number(today.slice(0, 4)) - 19}${today.slice(4)}`),
    supabase.from("bookings").select("person_id, class_sessions!inner(program_key, starts_at)").eq("gym_id", ctx.gymId).eq("class_sessions.program_key", "youth").gte("class_sessions.starts_at", `${addDays(today, -60)}T00:00:00Z`).limit(1000),
    supabase.from("athlete_tests").select("person_id").eq("gym_id", ctx.gymId),
  ]);
  const extra = [...new Set([...(booked ?? []).map((b) => b.person_id), ...(tested ?? []).map((t) => t.person_id)])].filter((id) => !(young ?? []).some((y) => y.id === id));
  const more = extra.length ? (await supabase.from("people").select("id, first_name, last_name, birthday, photo_url").in("id", extra)).data ?? [] : [];
  const athletes = [...(young ?? []), ...more].sort((a, b) => a.first_name.localeCompare(b.first_name));
  const testedIds = new Set((tested ?? []).map((t) => t.person_id));
  const pick = athletes.find((a) => a.id === sp.person);
  const rows = pick ? (((await supabase.from("athlete_tests").select("tested_on, block, results, notes").eq("person_id", pick.id).order("tested_on")).data ?? []) as TestRow[]) : [];
  const tests = testsFor(ctx.settings.rules);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Athlete tests</h1>
      {pick && <SetCrumb id="tests" label="Athlete tests" />}
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1">
        {athletes.map((a) => (
          <Link key={a.id} href={`/coach/tests?person=${a.id}`} className={cn("shrink-0 flex items-center gap-2 h-11 pl-1.5 pr-3 rounded-full border", a.id === pick?.id ? "bg-ink text-white border-ink" : "bg-surface border-line")}>
            <Avatar name={`${a.first_name} ${a.last_name}`} src={a.photo_url} size={30} />
            <span className="text-sm font-medium whitespace-nowrap">{a.first_name} {a.last_name.slice(0, 1)}.</span>
            {!testedIds.has(a.id) && <Badge tone="yellow">New</Badge>}
          </Link>
        ))}
        {!athletes.length && <p className="text-sm text-muted">No youth athletes yet. Kids show up here once they have a birthday on file or book a youth class.</p>}
      </div>
      {pick ? (
        <>
          <Card className="p-4"><h2 className="font-semibold mb-3">Enter results for {pick.first_name}{ageFrom(pick.birthday) != null ? ` (${ageFrom(pick.birthday)})` : ""}</h2><TestEntry personId={pick.id} tests={tests} today={today} /></Card>
          <Card className="p-4 space-y-4">
            <AthleteReport name={`${pick.first_name} ${pick.last_name}`} age={ageFrom(pick.birthday)} tests={tests} rows={rows} compact />
            <ShareReport personId={pick.id} label="Share report with parents" />
          </Card>
        </>
      ) : athletes.length > 0 && <p className="text-sm text-muted">Pick an athlete above.</p>}
    </div>
  );
}
