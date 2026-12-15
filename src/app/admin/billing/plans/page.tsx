import Link from "@/components/link";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Badge, ButtonLink, Empty } from "@/components/ui";
import { dollars as money } from "@/lib/utils";
import { PLAN_KINDS, intervalLabel } from "@/lib/billing-rules";
import { cardsReady } from "@/lib/stripe";
import { SyncAllButton } from "./sync-all";
import { Plus, Tag, ChevronRight } from "lucide-react";

export const metadata = { title: "Plans" };

export default async function PlansPage() {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const [{ data: plans }, { data: ms }] = await Promise.all([
    supabase.from("plans").select("*").eq("gym_id", ctx.gymId).order("is_active", { ascending: false }).order("sort_order").order("price_cents", { ascending: false }),
    supabase.from("memberships").select("plan_id").eq("gym_id", ctx.gymId).in("status", ["active", "frozen", "past_due"]),
  ]);
  const counts = new Map<string, number>();
  for (const m of ms ?? []) if (m.plan_id) counts.set(m.plan_id, (counts.get(m.plan_id) ?? 0) + 1);
  const stripeOn = await cardsReady(ctx.gymId);
  const progName = (k: string) => ctx.settings.programs.find((x) => x.key === k)?.name ?? k;
  const coversAll = (plans ?? []).filter((p) => p.is_active && p.kind !== "addon" && !(p.allowed_programs ?? []).length);
  const unsynced = (plans ?? []).filter((p) => p.is_active && !p.stripe_price_id).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Each plan is created in Stripe automatically when you save it. Change a price and new sign-ups get the new price; existing members keep theirs.</p>
        <div className="flex gap-2">
          {stripeOn && unsynced > 0 && <SyncAllButton count={unsynced} />}
          <ButtonLink href="/admin/billing/plans/new"><Plus size={16} />New plan</ButtonLink>
        </div>
      </div>
      {coversAll.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50 text-amber-950 text-sm" data-testid="covers-all-note">
          <p className="font-medium">{coversAll.length === 1 ? "1 plan covers" : `${coversAll.length} plans cover`} every program</p>
          <p className="mt-0.5">{coversAll.map((p) => p.name).join(", ")}. Members on {coversAll.length === 1 ? "it" : "these"} can book every class and see all programming (except Recovery and PT). Open a plan and tick only the programs it includes, for example just Bootcamp.</p>
        </Card>
      )}
      {!plans?.length ? (
        <Card><Empty icon={<Tag size={22} />} title="No plans yet" body="Start with your main membership, a class pack and a drop-in." action={<ButtonLink href="/admin/billing/plans/new">Create a plan</ButtonLink>} /></Card>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((p) => (
            <Link key={p.id} href={`/admin/billing/plans/${p.id}`} className={`group rounded-xl border border-line p-5 hover:border-line-strong ${p.is_active ? "bg-surface" : "bg-subtle border-dashed"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-xs text-muted">{PLAN_KINDS.find((k) => k.value === p.kind)?.label}</p>
                </div>
                <ChevronRight size={18} className="text-muted transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight">{money(p.price_cents)}<span className="text-sm font-normal text-muted">{intervalLabel(p.interval)}</span></p>
              {p.kind !== "addon" && <p className="mt-2 text-sm text-muted" data-covers>Covers: {(p.allowed_programs ?? []).length ? (p.allowed_programs as string[]).map(progName).join(", ") : <span className="text-amber-700 font-medium">every program</span>}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone="blue">{counts.get(p.id) ?? 0} on it</Badge>
                {p.visible_online ? <Badge tone="green">Online</Badge> : <Badge>Staff only</Badge>}
                {!p.is_active && <Badge>Archived</Badge>}
                {p.signup_fee_cents > 0 && <Badge>+{money(p.signup_fee_cents)} sign-up</Badge>}
                {p.sibling_discount_pct > 0 && <Badge tone="violet">{p.sibling_discount_pct}% sibling</Badge>}
                {stripeOn && (p.stripe_price_id ? <Badge tone="green">In Stripe</Badge> : <Badge tone="yellow">Not in Stripe yet</Badge>)}
                {p.is_sample && <Badge>Sample</Badge>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
