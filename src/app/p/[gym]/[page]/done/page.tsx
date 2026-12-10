import { notFound } from "next/navigation";
import { CheckCircle2, PenLine } from "lucide-react";
import { JoinShell } from "@/app/join/shell";
import { landingData } from "../data";

export const metadata = { title: "You're in" };

export default async function LandingDone({ params, searchParams }: { params: Promise<{ gym: string; page: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ gym, page }, sp] = await Promise.all([params, searchParams]);
  const d = await landingData(gym, page);
  if (!d) notFound();
  const name = (sp.n ?? "").slice(0, 40);
  const waiver = sp.w && /^[0-9a-f]{32}$/i.test(sp.w) ? sp.w : null;
  return (
    <JoinShell name={d.name} brand={d.brand}>
      <div className="text-center py-6">
        <CheckCircle2 size={56} className="mx-auto text-brand-strong" />
        <h1 className="text-2xl font-bold tracking-tight mt-4">{`You're in${name ? `, ${name}` : ""}!`}</h1>
        <p className="text-muted mt-2 max-w-sm mx-auto">
          {sp.m ? "Looks like you're already a member. We passed this to the front desk." : d.page.success_message || "We got your details and will be in touch soon."}
        </p>
        {waiver && (
          <div className="mt-6 rounded-2xl border border-line bg-surface p-5 text-left">
            <p className="font-semibold">One more step: sign your waiver</p>
            <p className="text-sm text-muted mt-1">Do it now and you can walk straight in. It takes about a minute.</p>
            <a href={`/p/${gym}/${page}/waiver/${waiver}`} className="mt-4 w-full min-h-12 rounded-2xl bg-brand text-brand-fg font-semibold flex items-center justify-center gap-2"><PenLine size={18} />Sign the waiver</a>
          </div>
        )}
        {d.address && <p className="text-xs text-muted mt-6">{d.name} · {d.address}</p>}
      </div>
    </JoinShell>
  );
}
