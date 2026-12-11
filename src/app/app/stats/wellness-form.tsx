"use client";
import { FeelForm, type Feel } from "@/components/feel-form";

/** "How are you feeling today?" on My stats (the same form members get after booking). */
export function WellnessForm({ personId, today, initial }: { personId: string; today: string; initial: Feel | null }) {
  return <FeelForm personId={personId} onDate={today} initial={initial} />;
}
