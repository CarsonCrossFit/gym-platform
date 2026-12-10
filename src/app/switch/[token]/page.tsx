import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { Button } from "@/components/ui";
import { completeCheckout } from "@/lib/billing";
import { createSwitchCheckout, switchPageData } from "@/lib/billing-switch";
import { getStripe, withGymStripe } from "@/lib/stripe";
import { money } from "@/lib/utils";
import { JoinShell } from "@/app/join/shell";
import type { Brand } from "@/lib/types";
import { CheckCircle2, Lock, Smartphone } from "lucide-react";

export const metadata = { title: "Keep your membership going", robots: { index: false } };

const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const per = (i: string | null) => (i === "week" ? "a week" : i === "year" ? "a year" : "a month");

// Secure link from the "please re-confirm your card" email/text. The long random token is the key: no login needed.
export default async function SwitchPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ saved?: string; session_id?: string; desk?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) notFound();
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("billing_switch").select("gym_id").eq("token", token).maybeSingle();
  if (!row) notFound();
  if (sp.session_id && getStripe()) { try { await withGymStripe(row.gym_id, () => completeCheckout(sp.session_id!)); } catch { /* the webhook retries */ } }
  const d = await switchPageData(token);
  if (!d) notFound();
  const { data: s } = await admin.from("gym_settings").select("brand").eq("gym_id", row!.gym_id).single();
  const brand = (s?.brand ?? {}) as Brand;
  const desk = sp.desk === "1";

  async function go() {
    "use server";
    redirect(await createSwitchCheckout(token, desk));
  }

  const many = d.open.length + d.done.length > 1;
  return (
    <JoinShell name={d.gymName} brand={brand}>
      {d.open.length === 0 && d.done.length > 0 ? (
        <div className="text-center py-8" data-testid="switch-done">
          <CheckCircle2 size={48} className="mx-auto text-emerald-600" />
          <h1 className="mt-4 text-2xl font-bold">You&apos;re all set, {d.firstName}!</h1>
          <p className="text-muted mt-2">Your card is saved. Nothing is charged today.</p>
          <ul className="mt-5 text-left rounded-2xl border border-line bg-surface divide-y divide-line">
            {d.done.map((l) => (
              <li key={l.membershipId} className="p-4 text-sm">
                <p className="font-semibold">{many && l.personName ? `${l.personName}: ` : ""}{l.plan}</p>
                <p className="text-muted">{money(l.cents)} {per(l.interval)}. First payment through the new app: <b className="text-ink">{longDate(l.first)}</b>.</p>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted mt-4">Kilo stops charging you from then, so you&apos;re never charged twice for the same month.</p>
          <a href="/app" className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brand text-brand-fg font-semibold px-5 h-12"><Smartphone size={18} />Open the new app</a>
        </div>
      ) : d.open.length === 0 ? (
        <div className="py-8 text-center">
          <h1 className="text-2xl font-bold">Nothing to do here</h1>
          <p className="text-muted mt-2">There&apos;s no membership waiting to move on this link. If that seems wrong, ask us at the front desk.</p>
        </div>
      ) : (
        <div className="py-4">
          <h1 className="text-2xl font-bold tracking-tight">Hi {d.firstName}, keep your membership going</h1>
          <p className="text-muted mt-2">{d.gymName} is moving to its own app for booking and billing. {many ? "Your memberships stay" : "Your membership stays"} exactly the same. Please add your card so payments carry on from the new app.</p>
          <ul className="mt-5 rounded-2xl border border-line bg-surface divide-y divide-line" data-testid="switch-lines">
            {d.open.map((l) => (
              <li key={l.membershipId} className="p-4 text-sm">
                <p className="font-semibold">{many && l.personName ? `${l.personName}: ` : ""}{l.plan}</p>
                <p className="text-muted">{money(l.cents)} {per(l.interval)}. Next payment: <b className="text-ink">{longDate(l.first)}</b>, your usual day.</p>
              </li>
            ))}
          </ul>
          <ul className="mt-4 space-y-1.5 text-sm text-muted list-disc pl-5">
            <li>You won&apos;t be charged today.</li>
            <li>From your next payment, the new app charges you instead of Kilo. You&apos;re never charged twice.</li>
            <li>You can use a card or Apple Pay / Google Pay where your phone offers it.</li>
          </ul>
          <form action={go} className="mt-6">
            <Button size="lg" className="w-full h-12 text-base" disabled={!d.cardsOn} data-testid="switch-add-card">Add my card securely</Button>
          </form>
          {!d.cardsOn && <p className="mt-2 text-sm text-center text-muted">Card payments aren&apos;t switched on yet. Please try again in a few days.</p>}
          <p className="mt-3 text-xs text-muted text-center inline-flex w-full items-center justify-center gap-1"><Lock size={12} />Secured by Stripe. We never see your card number.</p>
        </div>
      )}
    </JoinShell>
  );
}
