import Link from "@/components/link";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { Card } from "@/components/ui";
import { StartForm } from "./start-form";

export const metadata = { title: "Start your free trial" };
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: pub }, { data: isAdmin }, { data: plans }] = await Promise.all([
    supabase.rpc("platform_public"),
    user ? supabase.rpc("is_platform_admin") : Promise.resolve({ data: false }),
    supabaseAdmin().from("platform_plans").select("key, name, price_month_cents, member_limit").eq("is_public", true).order("sort"),
  ]);
  const p = (pub ?? {}) as { signups_open?: boolean; trial_days?: number; support_email?: string | null };
  const byAdmin = isAdmin === true;
  const open = !!p.signups_open;

  return (
    <div className="min-h-dvh grid place-items-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--color-zinc-200),_transparent_60%)]">
      <div className="w-full max-w-xl">
        {byAdmin ? (
          <>
            <p className="text-sm font-semibold text-brand-strong mb-2">Owner console</p>
            <h1 className="text-3xl font-black tracking-tight">Add a gym</h1>
            <p className="text-muted mt-2 mb-6">Creates the gym and its owner&apos;s login on a {p.trial_days ?? 14}-day trial. No password needed: the owner signs in with an email link. {open ? "" : "Public sign-ups are closed, so only you can add gyms right now."} <Link href="/platform/gyms" className="underline">Back to gyms</Link></p>
            <StartForm byAdmin trialDays={p.trial_days ?? 14} plans={plans ?? []} />
          </>
        ) : open ? (
          <>
            <p className="text-sm font-semibold text-brand-strong mb-2">{p.trial_days ?? 14}-day free trial · no card needed</p>
            <h1 className="text-3xl font-black tracking-tight">Start your gym</h1>
            <p className="text-muted mt-2 mb-6">Memberships, class booking, check-in, workouts and leaderboards, billing and a member app, all in one place. You can change everything later.</p>
            <StartForm trialDays={p.trial_days ?? 14} plans={plans ?? []} />
            <p className="text-sm text-muted mt-4 text-center">Already have an account? <Link href="/login" className="underline">Sign in</Link></p>
          </>
        ) : (
          <Card className="p-8 text-center" data-testid="signups-closed">
            <h1 className="text-2xl font-bold">Sign-ups aren&apos;t open yet</h1>
            <p className="text-muted mt-2">We&apos;re getting things ready.{p.support_email ? <> Want early access? Email <a className="underline" href={`mailto:${p.support_email}`}>{p.support_email}</a>.</> : null}</p>
            <p className="text-sm mt-4"><Link href="/login" className="underline">Sign in</Link></p>
          </Card>
        )}
      </div>
    </div>
  );
}
