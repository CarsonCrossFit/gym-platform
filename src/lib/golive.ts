import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { getStripe, stripeMode } from "./stripe";
import { emailConfigured, resendBase } from "./email";
import { twilioConfigured } from "./sms";
import { siteUrl } from "./site";

type Admin = ReturnType<typeof supabaseAdmin>;
export type ItemState = "ok" | "todo" | "warn";
export type GoLiveItem = {
  key: string; group: string; label: string; state: ItemState; detail: string;
  href?: string; hrefLabel?: string;
  /** Owner can tick this by hand (things the app can't see, or confirming an automatic check couldn't run). */
  manual?: boolean; ticked?: { at: string; note: string | null } | null;
};

const TIMEOUT = 6000;

/** Is the domain in EMAIL_FROM verified in Resend? null = couldn't tell (key can only send). */
async function resendDomain(): Promise<{ verified: boolean | null; detail: string }> {
  const from = process.env.EMAIL_FROM ?? "";
  const domain = (from.match(/@([^>\s]+)/)?.[1] ?? "").toLowerCase();
  if (!emailConfigured() || !domain) return { verified: false, detail: "Email isn't connected yet." };
  try {
    const r = await fetch(`${resendBase()}/domains`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(TIMEOUT) });
    if (r.status === 401 || r.status === 403) return { verified: null, detail: `Your Resend key can only send, so the app can't look up ${domain}. Tick this once Resend > Domains shows it as Verified.` };
    const j = (await r.json()) as { data?: { name: string; status: string }[] };
    const d = (j.data ?? []).find((x) => x.name.toLowerCase() === domain);
    if (!d) return { verified: false, detail: `${domain} isn't added in Resend yet (Resend > Domains > Add domain).` };
    return d.status === "verified" ? { verified: true, detail: `${domain} is verified, so emails come from your own domain.` } : { verified: false, detail: `${domain} is "${d.status}" in Resend. Add the DNS records it shows, then wait for Verified.` };
  } catch {
    return { verified: null, detail: "Couldn't reach Resend just now. Try again, or tick this once Resend shows the domain as Verified." };
  }
}

/** Is the business texting (A2P 10DLC) campaign approved on the messaging service? */
async function twilioA2p(): Promise<{ approved: boolean | null; detail: string }> {
  if (!twilioConfigured()) return { approved: false, detail: "Texting isn't connected yet." };
  const mg = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!mg) return { approved: null, detail: "You're sending from a single number, so the app can't check the registration. Tick this once Twilio shows your A2P campaign as Verified." };
  const sid = process.env.TWILIO_ACCOUNT_SID!, token = process.env.TWILIO_AUTH_TOKEN!;
  try {
    const r = await fetch(`https://messaging.twilio.com/v1/Services/${mg}/Compliance/Usa2p`, {
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` }, signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!r.ok) return { approved: null, detail: `Twilio answered ${r.status}. Tick this once Twilio shows your A2P campaign as Verified.` };
    const j = (await r.json()) as { compliance?: { campaign_status?: string }[] };
    const st = (j.compliance ?? []).map((c) => (c.campaign_status ?? "").toUpperCase());
    if (st.includes("VERIFIED")) return { approved: true, detail: "Your business texting campaign is approved, so carriers deliver your texts." };
    if (!st.length) return { approved: false, detail: "No business texting (A2P 10DLC) campaign is attached to your messaging service yet." };
    return { approved: false, detail: `Your texting campaign is ${st[0].toLowerCase().replace(/_/g, " ")}. Approval usually takes a few days.` };
  } catch {
    return { approved: null, detail: "Couldn't reach Twilio just now. Try again, or tick this once your campaign shows Verified." };
  }
}

/** Live Stripe keys, plus an enabled live webhook pointing at this site. */
async function stripeLive(): Promise<{ ok: boolean; detail: string }> {
  const stripe = getStripe();
  if (!stripe) return { ok: false, detail: "Stripe isn't connected yet." };
  if (stripeMode() !== "live") return { ok: false, detail: "Stripe is still on test keys. Swap in the live keys (they start sk_live_) in Vercel." };
  if (!process.env.STRIPE_WEBHOOK_SECRET) return { ok: false, detail: "Live keys are in, but the webhook signing secret (STRIPE_WEBHOOK_SECRET) isn't set." };
  const url = `${siteUrl()}/api/stripe/webhook`;
  try {
    const eps = await stripe.webhookEndpoints.list({ limit: 100 });
    const ep = eps.data.find((e) => e.url.replace(/\/$/, "") === url);
    if (!ep) return { ok: false, detail: `Live keys are in, but no live webhook points at ${url}.` };
    if (ep.status !== "enabled") return { ok: false, detail: "The live webhook exists but is turned off in Stripe." };
    return { ok: true, detail: "Live keys and a live webhook are set." };
  } catch (e) {
    return { ok: false, detail: `Couldn't check webhooks: ${(e as Error).message}` };
  }
}

// ---------------------------------------------------------------------------
// Reconciliation: the Kilo files vs what's here
// ---------------------------------------------------------------------------

type CountRow = { plan?: string; status: string; n: number };
export type ReconRow = { plan?: string; status: string; kilo: number; here: number; ok: boolean };

export async function reconciliation(gymId: string, admin: Admin = supabaseAdmin()) {
  const lastJob = async (kind: string) => (await admin.from("import_jobs").select("id, file_name, row_count, created_count, updated_count, skipped_count, created_at, source_counts").eq("gym_id", gymId).eq("kind", kind).order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  const [mJob, pJob, aJob, lJob] = await Promise.all([lastJob("memberships"), lastJob("members"), lastJob("attendance"), lastJob("leads")]);
  const since = ((pJob?.source_counts as { started_at?: string } | null)?.started_at) ?? null;
  const { data: counts } = await admin.rpc("golive_counts", { p_gym: gymId, p_since: since });
  const here = (counts ?? {}) as { memberships: CountRow[]; people: CountRow[]; attendance: number; leads: number; paying: number; kilo_billed: number };
  const key = (r: CountRow) => `${(r.plan ?? "").toLowerCase()}|${r.status}`;

  const compare = (kilo: CountRow[], ours: CountRow[], withPlan: boolean) => {
    const map = new Map<string, ReconRow>();
    for (const r of kilo) map.set(key(r), { ...(withPlan ? { plan: r.plan } : {}), status: r.status, kilo: r.n, here: 0, ok: false });
    for (const r of ours) {
      const k = key(r);
      const cur = map.get(k) ?? { ...(withPlan ? { plan: r.plan } : {}), status: r.status, kilo: 0, here: 0, ok: false };
      cur.here += r.n; map.set(k, cur);
    }
    const rows = [...map.values()].map((r) => ({ ...r, ok: r.kilo === r.here }));
    return rows.sort((a, b) => (a.plan ?? "").localeCompare(b.plan ?? "") || a.status.localeCompare(b.status));
  };
  const mKilo = ((mJob?.source_counts as { memberships?: CountRow[] } | null)?.memberships) ?? null;
  const pKilo = ((pJob?.source_counts as { people?: CountRow[] } | null)?.people) ?? null;
  const memberships = mKilo ? compare(mKilo, here.memberships ?? [], true) : [];
  // Members file vs here: everyone the last members file touched, by their status now.
  const people = pKilo && since ? compare(pKilo, here.people ?? [], false) : [];
  const { data: totals } = await admin.from("golive_items").select("detail, updated_at").eq("gym_id", gymId).eq("key", "kilo_totals").maybeSingle();
  const kiloActive = (totals?.detail as { active?: number } | null)?.active ?? null;
  const ready = !!mKilo && !!pKilo && !!since;
  const matches = ready && memberships.every((r) => r.ok) && people.every((r) => r.ok) && (kiloActive === null || kiloActive === here.paying);
  return {
    jobs: { memberships: mJob, members: pJob, attendance: aJob, leads: lJob },
    memberships, people, here, kiloActive, kiloActiveAt: totals?.updated_at ?? null, ready, matches,
    oldFiles: (!mKilo && !!mJob) || (!since && !!pJob),   // imported before the reconciliation existed: run the final import again
  };
}

// ---------------------------------------------------------------------------
// The checklist
// ---------------------------------------------------------------------------

export async function goLiveChecklist(gymId: string) {
  const admin = supabaseAdmin();
  const { data: ticks } = await admin.from("golive_items").select("key, done_at, note, detail").eq("gym_id", gymId);
  const tick = (k: string) => {
    const t = (ticks ?? []).find((x) => x.key === k);
    return t?.done_at ? { at: t.done_at as string, note: (t.note as string | null) ?? null } : null;
  };
  const detailOf = (k: string) => ((ticks ?? []).find((x) => x.key === k)?.detail ?? {}) as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const count = async (table: string, f: (q: any) => PromiseLike<{ count: number | null }>) => ((await f(admin.from(table).select("id", { count: "exact", head: true }))).count ?? 0);


  const [stripe, domain, a2p, recon] = await Promise.all([stripeLive(), resendDomain(), twilioA2p(), reconciliation(gymId, admin)]);
  const [{ data: waiver }, plansActive, plansOnline, samplePlans, templates, samplePeople, autosOn, autosAll, { data: staff }] = await Promise.all([
    admin.from("waiver_templates").select("version, created_by, created_at").eq("gym_id", gymId).eq("is_current", true).maybeSingle(),
    count("plans", (q) => q.eq("gym_id", gymId).eq("is_active", true).eq("is_sample", false)),
    count("plans", (q) => q.eq("gym_id", gymId).eq("is_active", true).eq("is_sample", false).eq("visible_online", true)),
    count("plans", (q) => q.eq("gym_id", gymId).eq("is_sample", true)),
    count("class_templates", (q) => q.eq("gym_id", gymId).eq("is_active", true).eq("is_sample", false)),
    count("people", (q) => q.eq("gym_id", gymId).eq("is_sample", true)),
    count("automations", (q) => q.eq("gym_id", gymId).eq("enabled", true)),
    count("automations", (q) => q.eq("gym_id", gymId)),
    admin.from("gym_users").select("role, user_id").eq("gym_id", gymId).in("role", ["manager", "front_desk", "coach"]),
  ]);
  const { data: sw } = await admin.from("billing_switch").select("status").eq("gym_id", gymId);
  const swOpen = (sw ?? []).filter((r) => ["waiting", "invited", "failed"].includes(r.status)).length;
  const swDone = (sw ?? []).filter((r) => r.status === "scheduled").length;
  const switchDate = (detailOf("switch_date").date as string | undefined) ?? null;
  const test = detailOf("test_charge");
  const { data: health } = await admin.from("health_reports").select("sent_at, is_test").eq("gym_id", gymId).not("sent_at", "is", null).order("sent_at", { ascending: false });
  const realHealth = (health ?? []).find((h) => !h.is_test), testHealth = (health ?? []).find((h) => h.is_test);
  const alertTest = detailOf("alert_test");
  const roles = (r: string) => (staff ?? []).filter((s) => s.role === r).length;
  const staffN = staff?.length ?? 0;
  const noLogin = (await import("./member-access").then((m) => m.membersWithoutLogin(gymId, admin))).length;
  const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const items: GoLiveItem[] = [
    // Money
    { key: "stripe_live", group: "Money", label: "Stripe live keys and live webhook set", state: stripe.ok ? "ok" : "todo", detail: stripe.detail, href: "/admin/settings/connections", hrefLabel: "Connections" },
    { key: "test_charge", group: "Money", label: "A real $1 test charge worked and was refunded",
      state: tick("test_charge") ? "ok" : test.payment_intent ? "warn" : "todo",
      detail: tick("test_charge") ? `Charged and refunded on ${fmt(tick("test_charge")!.at)}.` : test.payment_intent ? "A test ran in Stripe test mode. Run it again once live keys are in." : "Press the button below, pay $1 with your own card, and the app refunds it straight away." },
    { key: "payments_moved", group: "Money", label: "Members' payments moved from Kilo",
      state: sw?.length && swOpen === 0 ? "ok" : swDone > 0 ? "warn" : "todo",
      detail: !sw?.length ? "Not started. Pick a switch date and move cards on the Moving payments page." : `${swDone} of ${swDone + swOpen} memberships moved${swOpen ? `, ${swOpen} to go` : ""}.`,
      href: "/admin/settings/go-live/payments", hrefLabel: "Moving payments" },
    { key: "kilo_billing_off", group: "Money", label: switchDate ? `Auto-billing stopped in Kilo from ${fmt(`${switchDate}T12:00:00Z`)}` : "Auto-billing stopped in Kilo from the switch date",
      state: tick("kilo_billing_off") ? "ok" : "todo", manual: true, ticked: tick("kilo_billing_off"),
      detail: "So nobody is charged twice. Ask Kilo support for the quickest way to stop all recurring billing from your switch date, then tick this." },
    // Messages
    { key: "email_domain", group: "Messages", label: "Email domain verified", state: domain.verified || tick("email_domain") ? "ok" : "todo",
      detail: domain.detail, manual: domain.verified === null, ticked: tick("email_domain"), href: "/admin/settings/connections", hrefLabel: "Connections" },
    { key: "texting", group: "Messages", label: "Twilio number and business texting registration approved", state: a2p.approved || tick("texting") ? "ok" : "todo",
      detail: a2p.detail, manual: a2p.approved === null, ticked: tick("texting"), href: "/admin/settings/connections", hrefLabel: "Connections" },
    // Gym setup
    { key: "waivers", group: "Gym setup", label: "Waiver published", state: waiver?.created_by || tick("waivers") ? "ok" : "todo", manual: !waiver?.created_by, ticked: tick("waivers"),
      detail: !waiver ? "No waiver yet." : waiver.created_by ? `Version ${waiver.version} is live.` : "Still the starter waiver. Read it and save your own version (or tick if the starter text is right for you).",
      href: "/admin/settings/waivers", hrefLabel: "Waiver" },
    { key: "plans_final", group: "Gym setup", label: "Plans and prices final", state: tick("plans_final") && !samplePlans ? "ok" : "todo", manual: true, ticked: tick("plans_final"),
      detail: `${plansActive} active plan${plansActive === 1 ? "" : "s"}, ${plansOnline} shown online.${samplePlans ? ` ${samplePlans} sample plan${samplePlans === 1 ? "" : "s"} still there.` : ""} Tick once the names and prices are what members should see.`,
      href: "/admin/billing/plans", hrefLabel: "Plans" },
    { key: "schedule", group: "Gym setup", label: "Schedule built", state: templates > 0 ? "ok" : "todo",
      detail: templates ? `${templates} weekly class time${templates === 1 ? "" : "s"} set up.` : "No real classes yet (sample classes don't count).", href: "/admin/schedule", hrefLabel: "Schedule" },
    { key: "staff_invited", group: "Gym setup", label: "Staff invited", state: staffN > 0 ? "ok" : "todo",
      detail: staffN ? `${roles("manager")} manager, ${roles("front_desk")} front desk, ${roles("coach")} coach logins.` : "Nobody invited yet.", href: "/admin/staff", hrefLabel: "Staff" },
    { key: "automations_reviewed", group: "Gym setup", label: "Automations reviewed", state: tick("automations_reviewed") ? "ok" : "todo", manual: true, ticked: tick("automations_reviewed"),
      detail: `${autosOn} of ${autosAll} turned on. Read each one's messages, turn on the ones you want, then tick this.`, href: "/admin/marketing?tab=automations", hrefLabel: "Automations" },
    { key: "sample_wiped", group: "Gym setup", label: "Sample data wiped", state: samplePeople === 0 ? "ok" : "todo",
      detail: samplePeople ? `${samplePeople} sample people still in the app.` : "No sample people left.", href: "/admin/settings/sample-data", hrefLabel: "Sample data" },
    // Data
    { key: "kilo_import", group: "Kilo data", label: "Final import from Kilo (members, memberships, attendance, leads)",
      state: recon.jobs.members && recon.jobs.memberships && recon.jobs.attendance && recon.jobs.leads ? "ok" : recon.jobs.members || recon.jobs.memberships ? "warn" : "todo",
      detail: ["members", "memberships", "attendance", "leads"].map((k) => { const j = recon.jobs[k as keyof typeof recon.jobs]; return `${k[0].toUpperCase()}${k.slice(1)}: ${j ? fmt(j.created_at) : "not yet"}`; }).join(" · "),
      href: "/admin/settings/import", hrefLabel: "Import" },
    { key: "reconciliation", group: "Kilo data", label: "Member counts match Kilo", state: recon.matches ? "ok" : recon.ready ? "warn" : "todo",
      detail: !recon.ready ? (recon.oldFiles ? "Run the members and memberships imports once more so the app can count what's in the Kilo files." : "Import the Kilo members and memberships files first.") : recon.matches ? "Every plan and status matches the Kilo files." : `${recon.memberships.filter((r) => !r.ok).length + recon.people.filter((r) => !r.ok).length} line(s) don't match. See the reconciliation below.` },
    // Safety
    { key: "backups", group: "Safety and monitoring", label: "Backups on", state: tick("backups") ? "ok" : "todo", manual: true, ticked: tick("backups"),
      detail: "Supabase's free plan has no backups and pauses after a quiet week. Upgrade the project to Pro (Supabase > Settings > Billing, $25 a month) for daily backups, then tick this." },
    { key: "hosting", group: "Safety and monitoring", label: "Hosting on a business plan", state: tick("hosting") ? "ok" : "todo", manual: true, ticked: tick("hosting"),
      detail: "Vercel's free Hobby plan is for personal, non-commercial sites. Move the project to Pro (Vercel > Settings > Billing, $20 a month) before members pay through it." },
    { key: "error_alerts", group: "Safety and monitoring", label: "Error alerts reach you", state: alertTest.ok ? "ok" : "todo",
      detail: alertTest.ok ? `Test alert emailed on ${fmt(String(alertTest.at))}.` : emailConfigured() ? "Send a test alert from the Status page and check your inbox." : "Needs email connected first.",
      href: "/admin/settings/status", hrefLabel: "Status" },
    { key: "health_email", group: "Safety and monitoring", label: "Weekly health email received", state: realHealth ? "ok" : testHealth ? "warn" : "todo",
      detail: realHealth ? `Last one sent ${fmt(realHealth.sent_at!)}.` : testHealth ? `Test sent ${fmt(testHealth.sent_at!)}. The first real one goes out next Monday morning.` : "Goes out every Monday morning. Send a test from the Status page.",
      href: "/admin/settings/status", hrefLabel: "Status" },
    // People
    { key: "staff_trained", group: "People", label: "Staff have read their guide", state: tick("staff_trained") ? "ok" : "todo", manual: true, ticked: tick("staff_trained"),
      detail: "One page per role under Help. Share the link with each person.", href: "/admin/help", hrefLabel: "Help" },
    { key: "member_logins", group: "People", label: "Members can sign in to the app", state: noLogin === 0 ? "ok" : "todo",
      detail: noLogin ? `${noLogin} current member${noLogin === 1 ? "" : "s"} with an email can't sign in yet. One button in the launch kit sets them all up (nothing is emailed).` : "Every current member with an email can sign in.",
      href: "/admin/settings/go-live/launch-kit", hrefLabel: "Launch kit" },
    { key: "members_told", group: "People", label: "Members told about the app", state: tick("members_told") ? "ok" : "todo", manual: true, ticked: tick("members_told"),
      detail: "Email, text, QR poster and FAQ are ready in the launch kit.", href: "/admin/settings/go-live/launch-kit", hrefLabel: "Launch kit" },
  ];
  return { items, switchDate, done: items.filter((i) => i.state === "ok").length, total: items.length, recon };
}
