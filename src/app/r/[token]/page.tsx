import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { ThemeStyle, Logo } from "@/components/theme";
import { AthleteReport, type TestRow } from "@/components/youth/athlete-report";
import { testsFor, type YouthTest } from "@/lib/youth";
import { PrintButton } from "./print-button";

export const metadata = { title: "Athlete progress", robots: { index: false } };

type Rep = { name: string; first_name: string; age: number | null; gym: string; logo: string | null; accent: string | null; tests: TestRow[]; attended_8wk: number; tests_config: YouthTest[] | null };

/** Shareable parent report (no sign-in; the link is the key and can be reset by staff or the parent). */
export default async function ReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{16,64}$/.test(token)) notFound();
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("athlete_report", { p_token: token });
  const r = data as Rep | null;
  if (!r) notFound();
  return (
    <div className="min-h-dvh bg-bg print:bg-white">
      <ThemeStyle accent={r.accent} />
      <div className="max-w-3xl mx-auto p-5 space-y-5">
        <div className="flex items-center gap-3">
          <Logo name={r.gym} logo={r.logo} size={36} />
          <span className="font-bold flex-1">{r.gym}</span>
          <PrintButton />
        </div>
        <AthleteReport name={r.name} age={r.age} gym={r.gym} tests={testsFor({ youth_tests: r.tests_config })} rows={r.tests} attended8wk={r.attended_8wk} />
        <p className="text-xs text-muted print:hidden">Tip: tap &ldquo;Save as PDF&rdquo;, then pick &ldquo;Save as PDF&rdquo; as the printer in the box that opens to keep a copy.</p>
      </div>
    </div>
  );
}
