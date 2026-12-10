// Owner console: one number per customer gym that says "are they actually using it?" (no imports: unit-tested).
export type PlatformGym = {
  id: string; name: string; slug: string; created_at: string;
  plan_key: string; plan_name: string; status: "trial" | "active" | "past_due" | "read_only" | "cancelled" | "comped";
  billing_interval: "month" | "year"; trial_ends_at: string | null; flags: Record<string, boolean>; note: string | null;
  past_due_since: string | null; cancelled_at: string | null; signup_source: string | null;
  active_members: number; member_limit: number | null; mrr_cents: number;
  last_staff_login: string | null; checkins_14: number; checkins_prev_14: number;
  owner_email: string | null; support_open: boolean; setup_done: number; setup_total: number;
};

export type Health = { score: number; label: "Healthy" | "Watch" | "At risk"; reasons: string[] };

export function gymHealth(g: Pick<PlatformGym, "last_staff_login" | "checkins_14" | "checkins_prev_14" | "setup_done" | "setup_total" | "active_members">, now = Date.now()): Health {
  const reasons: string[] = [];
  let score = 0;
  // staff using it (25), members coming in (15) and holding steady (25), set up (20), has members (15)
  const days = g.last_staff_login ? (now - new Date(g.last_staff_login).getTime()) / 86_400_000 : Infinity;
  if (days <= 3) score += 25;
  else if (days <= 7) { score += 15; reasons.push("Staff haven't signed in for a few days"); }
  else if (days <= 14) { score += 8; reasons.push("No staff sign-in this week"); }
  else reasons.push(g.last_staff_login ? "No staff sign-in for 2+ weeks" : "Staff have never signed in");

  if (g.checkins_14 > 0) {
    score += 15;
    const change = g.checkins_prev_14 > 0 ? (g.checkins_14 - g.checkins_prev_14) / g.checkins_prev_14 : 0;
    const down = `Check-ins down ${Math.round(-change * 100)}% on the 2 weeks before`;
    if (change >= -0.1) score += 25;
    else if (change >= -0.3) { score += 12; reasons.push(down); }
    else if (change >= -0.6) reasons.push(down);
    else { score -= 15; reasons.push(down); }
  } else reasons.push("No check-ins in 2 weeks");

  const total = Math.max(1, g.setup_total);
  score += Math.round((Math.min(g.setup_done, total) / total) * 20);
  if (g.setup_done < total) reasons.push(`Setup ${g.setup_done} of ${total} done`);

  if (g.active_members > 0) score += 15; else reasons.push("No active members yet");

  score = Math.max(0, Math.min(100, score));
  return { score, label: score >= 70 ? "Healthy" : score >= 40 ? "Watch" : "At risk", reasons };
}

/** Which gyms need the owner's attention today, most urgent first. */
export function needsAttention(gyms: PlatformGym[], now = Date.now()) {
  const out: { gym: PlatformGym; why: string; rank: number }[] = [];
  for (const g of gyms) {
    if (g.status === "comped" || g.status === "cancelled") continue;
    if (g.status === "past_due" || g.status === "read_only") { out.push({ gym: g, why: g.status === "past_due" ? "Software payment failed" : "Paused for non-payment", rank: 0 }); continue; }
    if (g.status === "trial" && g.trial_ends_at) {
      const left = Math.ceil((new Date(g.trial_ends_at).getTime() - now) / 86_400_000);
      if (left <= 3) { out.push({ gym: g, why: left <= 0 ? "Trial has ended" : `Trial ends in ${left} day${left === 1 ? "" : "s"}`, rank: 1 }); continue; }
    }
    const h = gymHealth(g, now);
    if (h.label === "At risk") out.push({ gym: g, why: h.reasons[0] ?? "Low use", rank: 2 });
    else if (g.member_limit && g.active_members >= g.member_limit * 0.9) out.push({ gym: g, why: `Near the member limit (${g.active_members} of ${g.member_limit})`, rank: 3 });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
