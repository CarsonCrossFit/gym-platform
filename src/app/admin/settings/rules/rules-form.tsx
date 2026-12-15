"use client";
import { useActionState } from "react";
import { Card, CardHeader, Input, Toggle } from "@/components/ui";
import { SubmitButton, Result, FormActions } from "@/components/form-bits";
import { saveRules } from "../actions";
import type { Rules } from "@/lib/types";

function Row({ label, hint, name, value, suffix, step, money }: { label: string; hint?: string; name: string; value: unknown; suffix: string; step?: string; money?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <div className="flex items-center gap-2">
        {money && <span className="text-sm text-muted">$</span>}
        <Input type="number" min={0} step={step ?? "1"} name={name} aria-label={`${label} (${suffix})`} defaultValue={money ? Number(value ?? 0) / 100 : Number(value ?? 0)} className="w-24 h-10 text-right" />
        <span className="text-sm text-muted w-20">{suffix}</span>
      </div>
    </div>
  );
}

export function RulesForm({ rules: r }: { rules: Rules }) {
  const [state, action] = useActionState(saveRules, null);
  return (
    <form action={action} className="space-y-6">
      {/* side by side on big screens, so each box stays close to its label */}
      <div className="space-y-6 2xl:grid 2xl:grid-cols-2 2xl:items-start 2xl:gap-6 2xl:space-y-0">
      <Card>
        <CardHeader title="Class booking" subtitle="Used when class booking goes live in Phase 3." />
        <div className="divide-y divide-line">
          <Row label="Booking opens" name="booking_window_days" value={r.booking_window_days} suffix="days ahead" />
          <Row label="Booking closes" hint="0 = at class start" name="booking_closes_minutes_before" value={r.booking_closes_minutes_before} suffix="min before" />
          <Row label="Free cancellation until" hint="After this it counts as a late cancel" name="cancel_cutoff_hours" value={r.cancel_cutoff_hours} suffix="hours before" />
          <Row label="Mark no-show if not checked in" name="no_show_after_minutes" value={r.no_show_after_minutes} suffix="min after start" />
          <Row label="Stop waitlist auto-promotion" name="waitlist_cutoff_minutes" value={r.waitlist_cutoff_minutes} suffix="min before" />
          <div className="px-5 py-3 space-y-2">
            <Toggle name="late_cancel_fee_enabled" defaultChecked={!!r.late_cancel_fee_enabled} label="Charge late-cancel and no-show fees" />
          </div>
          <Row label="Late-cancel fee" name="late_cancel_fee_cents" value={r.late_cancel_fee_cents} suffix="" step="0.01" money />
          <Row label="No-show fee" name="no_show_fee_cents" value={r.no_show_fee_cents} suffix="" step="0.01" money />
          <div className="px-5 py-3"><Toggle name="show_class_roster" defaultChecked={r.show_class_roster !== false} label="Members can see who's booked in each class" hint="First name and last initial, in the member app's Schedule." /></div>
          <div className="px-5 py-3"><Toggle name="programming_by_plan" defaultChecked={r.programming_by_plan !== false} label="Members only see workouts their membership covers" hint="Uses the programs ticked on each plan, like booking does. A Bootcamp-only member won't see CrossFit workouts." /></div>
          <div className="px-5 py-3"><Toggle name="foundations_required" defaultChecked={!!r.foundations_required} label="New members must finish Foundations before regular classes" hint="Coaches can mark someone exempt." /></div>
        </div>
      </Card>
      <div className="space-y-6">
      <Card>
        <CardHeader title="Billing" subtitle="Used when payments go live in Phase 2." />
        <div className="divide-y divide-line">
          <Row label="Block booking when a payment is overdue by" name="past_due_lock_days" value={r.past_due_lock_days} suffix="days" />
          <Row label="Failed payment: lock booking on day" name="dunning_lock_day" value={r.dunning_lock_day} suffix="" />
          <Row label="Failed payment: cancel membership on day" name="dunning_cancel_day" value={r.dunning_cancel_day} suffix="" />
          <Row label="Longest freeze" name="freeze_max_weeks" value={r.freeze_max_weeks} suffix="weeks" />
          <Row label="Freezes allowed per year" name="freeze_max_per_year" value={r.freeze_max_per_year} suffix="" />
          <Row label="Freeze fee" name="freeze_fee_cents" value={r.freeze_fee_cents} suffix="" step="0.01" money />
        </div>
      </Card>
      <Card>
        <CardHeader title="Goals and messaging" />
        <div className="divide-y divide-line">
          <Row label="Paying member goal" hint="Shown as a progress bar on the dashboard" name="paying_member_goal" value={r.paying_member_goal} suffix="members" />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div><p className="text-sm font-medium">Quiet hours for marketing texts</p><p className="text-xs text-muted">No marketing texts between these times</p></div>
            <div className="flex items-center gap-2 text-sm">
              <Input type="time" name="quiet_hours_start" aria-label="Quiet hours start" defaultValue={String(r.quiet_hours_start ?? "20:00")} className="w-32 h-10" /> to
              <Input type="time" name="quiet_hours_end" aria-label="Quiet hours end" defaultValue={String(r.quiet_hours_end ?? "08:00")} className="w-32 h-10" />
            </div>
          </div>
        </div>
      </Card>
      </div>
      </div>
      <FormActions state={state}><SubmitButton>Save rules</SubmitButton></FormActions>
    </form>
  );
}
