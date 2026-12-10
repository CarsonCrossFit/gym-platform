import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, CardHeader, Badge } from "@/components/ui";
import { FEATURES, STATUS_LABEL, trialDaysLeft, type Account } from "@/lib/plan";
import { fmtDate, fmtDateTime, money, cn } from "@/lib/utils";
import { Check, Minus } from "lucide-react";
import { Run } from "../go-live/client";
import { choosePlan } from "@/lib/account-actions";
import { SupportAccess } from "./client";

export const metadata = { title: "Plan & billing" };
export const dynamic = "force-dynamic";

type Plan = { key: string; name: string; tagline: string; price_month_cents: number; price_year_cents: number; member_limit: number | null; staff_limit: number | null; location_limit: number; sms_included: number; features: string[]; sort: number };
type Usage = { active_members: number; member_limit: number | null; staff: number; staff_limit: number | null };

const AUDIT_WORD: Record<string, string> = {
  support_granted: "You let support look", support_revoked: "You turned support access off", support_start: "Support opened your gym (look-only)",
  support_end: "Support left your gym", plan_changed: "Plan changed", status_changed: "Account status changed", trial_extended: "Trial extended",
  flags_changed: "Feature switched on or off",
};

export default async function PlanPage() {
  const ctx = await requireContext(["owner"]);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const [{ data: plans }, { data: usage }, { data: grants }, { data: log }] = await Promise.all([
    supabase.from("platform_plans").select("*").eq("is_public", true).order("sort"),
    supabase.rpc("gym_plan_usage", { p_gym: ctx.gymId }),
    supabase.from("support_grants").select("expires_at, revoked_at").eq("gym_id", ctx.gymId).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("expires_at", { ascending: false }).limit(1),
    supabase.from("platform_audit").select("at, action, actor_email, detail").eq("gym_id", ctx.gymId).order("at", { ascending: false }).limit(15),
  ]);
  const a: Account = ctx.account;
  const u = (usage ?? { active_members: 0, member_limit: null, staff: 0, staff_limit: null }) as Usage;
  const comped = a.status === "comped";
  const days = trialDaysLeft(a);
  const grant = grants?.[0];

  return (
    <div className="space-y-5">
      <Card className="p-5" data-testid="plan-current" data-plan={a.plan} data-status={a.status}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">Your gym software plan</p>
            <h2 className="text-2xl font-bold">{comped ? "Everything, free" : a.plan_name}</h2>
            <p className="text-sm text-muted mt-1">
              {comped ? "This is the gym the platform runs on, so it has every feature at no cost."
                : days !== null ? `Free trial, ${days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`} (until ${fmtDate(a.trial_ends_at, tz)}). Nothing is charged during the trial.`
                : STATUS_LABEL[a.status]}
            </p>
          </div>
          <Badge tone={comped || a.status === "active" ? "green" : a.status === "trial" ? "blue" : "red"}>{STATUS_LABEL[a.status]}</Badge>
        </div>
        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          <Meter label="Active members" used={u.active_members} limit={u.member_limit} testId="usage-members" />
          <Meter label="Staff logins" used={u.staff} limit={u.staff_limit} testId="usage-staff" />
        </div>
      </Card>

      {!comped && (
        <Card>
          <CardHeader title="Plans" subtitle={a.status === "trial" ? "Try any plan during your trial. You'll choose how to pay before it ends." : "Prices are per gym, per month. A year costs 10 months."} />
          <div className="grid md:grid-cols-3 gap-4 p-5 pt-0">
            {((plans ?? []) as Plan[]).map((p) => {
              const current = p.key === a.plan;
              return (
                <div key={p.key} className={cn("rounded-2xl border p-4 flex flex-col", current ? "border-brand ring-2 ring-brand" : "border-line")} data-testid="plan-card" data-plan={p.key}>
                  <div className="flex items-center justify-between"><h3 className="font-bold text-lg">{p.name}</h3>{current && <Badge tone="blue">Current</Badge>}</div>
                  <p className="text-sm text-muted">{p.tagline}</p>
                  <p className="mt-3"><span className="text-2xl font-bold">{money(p.price_month_cents)}</span><span className="text-sm text-muted"> /month</span></p>
                  <p className="text-xs text-muted">{p.member_limit ? `Up to ${p.member_limit} active members` : "Unlimited members"} · {p.staff_limit ? `${p.staff_limit} staff` : "unlimited staff"}{p.location_limit > 1 ? ` · ${p.location_limit} locations` : ""}</p>
                  <ul className="mt-3 space-y-1 text-sm flex-1">
                    {FEATURES.map((f) => (
                      <li key={f.key} className={cn("flex gap-2", !p.features.includes(f.key) && "text-muted/70")}>
                        {p.features.includes(f.key) ? <Check size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : <Minus size={16} className="shrink-0 mt-0.5" />}{f.label}
                      </li>
                    ))}
                  </ul>
                  {!current && a.status === "trial" && <Run action={choosePlan.bind(null, p.key)} label={`Try ${p.name}`} className="mt-4" testId={`choose-${p.key}`} />}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {!comped && (
        <Card>
          <CardHeader title="Let support look at your gym" subtitle="If you need help, you can let the support team see your gym for a while. They can look but can't change anything, and every visit is logged below." />
          <div className="px-5 pb-5"><SupportAccess open={!!grant} until={grant ? fmtDateTime(grant.expires_at, tz) : null} /></div>
        </Card>
      )}

      <Card>
        <CardHeader title="Account history" subtitle="Plan changes and support visits for your gym." />
        {log?.length ? (
          <ul className="divide-y divide-line" data-testid="account-log">
            {log.map((l, i) => (
              <li key={i} className="px-5 py-3 text-sm flex flex-wrap justify-between gap-2">
                <span>{AUDIT_WORD[l.action] ?? l.action}{l.action === "plan_changed" && l.detail?.to ? ` to ${String(l.detail.to)}` : ""}{l.actor_email && l.action.startsWith("support_") && !l.action.endsWith("granted") && !l.action.endsWith("revoked") ? ` (${l.actor_email})` : ""}</span>
                <span className="text-muted">{fmtDateTime(l.at, tz)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 text-sm text-muted">Nothing yet.</p>}
      </Card>
    </div>
  );
}

function Meter({ label, used, limit, testId }: { label: string; used: number; limit: number | null; testId: string }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const near = limit ? used / limit >= 0.9 : false;
  return (
    <div data-testid={testId} data-used={used} data-limit={limit ?? ""}>
      <div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className={cn("tabular-nums", near && "text-amber-700 font-semibold")}>{used}{limit ? ` of ${limit}` : " (no limit)"}</span></div>
      <div className="mt-1.5 h-2 rounded-full bg-line overflow-hidden">{limit ? <div className={cn("h-full rounded-full", near ? "bg-amber-500" : "bg-brand")} style={{ width: `${pct}%` }} /> : <div className="h-full w-full bg-emerald-200" />}</div>
    </div>
  );
}
