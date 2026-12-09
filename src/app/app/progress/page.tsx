import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { Card } from "@/components/ui";
import { ageFrom } from "@/lib/utils";
import { testsFor } from "@/lib/youth";
import { AthleteReport, type TestRow } from "@/components/youth/athlete-report";
import { ShareReport } from "@/components/youth/test-entry";

export const metadata = { title: "Progress" };

/** Parents: each child's athlete test results, with a shareable / printable report. */
export default async function ProgressPage() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { family } = await myFamily(ctx);
  const ids = family.map((f) => f.id);
  const { data } = ids.length ? await supabase.from("athlete_tests").select("person_id, tested_on, block, results, notes").in("person_id", ids).order("tested_on") : { data: [] };
  const rows = (data ?? []) as (TestRow & { person_id: string })[];
  const athletes = family.filter((f) => rows.some((r) => r.person_id === f.id));
  const tests = testsFor(ctx.settings.rules);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black tracking-tight">Athlete progress</h1>
      {!athletes.length && <Card className="p-6 text-center text-sm text-muted">Test results from youth athlete assessments show up here after the first test day.</Card>}
      {athletes.map((a) => (
        <Card key={a.id} className="p-4 space-y-4">
          <AthleteReport name={`${a.first_name} ${a.last_name}`} age={ageFrom(a.birthday)} tests={tests} rows={rows.filter((r) => r.person_id === a.id)} />
          <ShareReport personId={a.id} />
        </Card>
      ))}
    </div>
  );
}
