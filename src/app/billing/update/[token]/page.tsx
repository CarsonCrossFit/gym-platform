import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/server";
import { Button } from "@/components/ui";
import { createUpdateCardSession, completeCheckout } from "@/lib/billing";
import { getStripe, withGymStripe, cardsReady } from "@/lib/stripe";
import { money } from "@/lib/utils";
import { JoinShell } from "@/app/join/shell";
import type { Brand } from "@/lib/types";
import { CheckCircle2, Lock } from "lucide-react";

export const metadata = { title: "Update your card", robots: { index: false } };

// Secure link from the failed-payment email/text. The long random token is the key: no login needed.
async function load(token: string) {
  if (!/^[A-Za-z0-9_-]{24,}$/.test(token)) return null;
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("memberships").select("id, gym_id, person_id, payer_person_id, status, price_cents, plans(name)").eq("update_card_token", token).maybeSingle();
  if (!m) return null;
  const [{ data: p }, { data: s }, { data: g }] = await Promise.all([
    admin.from("people").select("first_name").eq("id", m.payer_person_id ?? m.person_id).single(),
    admin.from("gym_settings").select("brand").eq("gym_id", m.gym_id).single(),
    admin.from("gyms").select("name").eq("id", m.gym_id).single(),
  ]);
  const brand = (s?.brand ?? {}) as Brand;
  return { m, first: p?.first_name ?? "there", brand, name: brand.name || g?.name || "Your gym" };
}

export default async function UpdateCardPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ updated?: string; session_id?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const d = await load(token);
  if (!d) notFound();
  if (sp.session_id && getStripe()) { try { await withGymStripe(d.m.gym_id, () => completeCheckout(sp.session_id!)); } catch { /* webhook will retry */ } }
  const plan = (d.m.plans as unknown as { name: string } | null)?.name ?? "membership";

  async function go() {
    "use server";
    const x = await load(token);
    if (!x) return;
    const url = await createUpdateCardSession({ personId: x.m.payer_person_id ?? x.m.person_id, membershipId: x.m.id, returnPath: `/billing/update/${token}` });
    redirect(url);
  }

  return (
    <JoinShell name={d.name} brand={d.brand}>
      {sp.updated ? (
        <div className="text-center py-10">
          <CheckCircle2 size={48} className="mx-auto text-emerald-600" />
          <h1 className="mt-4 text-2xl font-bold">Thanks, {d.first}!</h1>
          <p className="text-muted mt-2">Your new card is saved and we&apos;re retrying the payment now. You&apos;ll get a receipt by email once it goes through.</p>
        </div>
      ) : (
        <div className="py-6">
          <h1 className="text-2xl font-bold tracking-tight">Hi {d.first}, let&apos;s fix your payment</h1>
          <p className="text-muted mt-2">
            {d.m.status === "past_due"
              ? <>We couldn&apos;t charge {d.m.price_cents ? money(d.m.price_cents) : "your payment"} for your {plan}. Add a new card or bank account and we&apos;ll try again right away.</>
              : <>Update the card used for your {plan}.</>}
          </p>
          <form action={go} className="mt-6">
            <Button size="lg" className="w-full h-12 text-base" disabled={!(await cardsReady(d.m.gym_id))}>Update my card</Button>
          </form>
          <p className="mt-3 text-xs text-muted text-center inline-flex w-full items-center justify-center gap-1"><Lock size={12} />Secured by Stripe. We never see your card number.</p>
        </div>
      )}
    </JoinShell>
  );
}
