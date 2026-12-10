import { test } from "node:test";
import assert from "node:assert/strict";
import { gymHealth, needsAttention, type PlatformGym } from "../src/lib/platform-health.ts";
import { slugify, uniqueSlug, suggestPlan, RESERVED_SLUGS } from "../src/lib/signup.ts";

const now = Date.parse("2026-12-10T12:00:00Z");
const day = (n: number) => new Date(now - n * 86_400_000).toISOString();
const gym = (o: Partial<PlatformGym>): PlatformGym => ({
  id: "g", name: "Gym", slug: "gym", created_at: day(30), plan_key: "growth", plan_name: "Growth", status: "active", billing_interval: "month",
  trial_ends_at: null, flags: {}, note: null, past_due_since: null, cancelled_at: null, signup_source: "signup", active_members: 120, member_limit: 200,
  mrr_cents: 17900, last_staff_login: day(1), checkins_14: 400, checkins_prev_14: 410, owner_email: "o@x.com", support_open: false, setup_done: 7, setup_total: 7, ...o,
});

test("a busy, set-up gym is healthy; a quiet one is at risk with reasons", () => {
  const h = gymHealth(gym({}), now);
  assert.equal(h.label, "Healthy");
  assert.equal(h.score, 100);
  assert.deepEqual(h.reasons, []);
  const q = gymHealth(gym({ last_staff_login: day(20), checkins_14: 0, setup_done: 2, active_members: 0 }), now);
  assert.equal(q.label, "At risk");
  assert.ok(q.reasons.includes("No check-ins in 2 weeks"));
  assert.ok(q.reasons.some((r) => r.startsWith("Setup 2 of 7")));
  const never = gymHealth(gym({ last_staff_login: null }), now);
  assert.ok(never.reasons.includes("Staff have never signed in"));
  const drop = gymHealth(gym({ checkins_14: 100, checkins_prev_14: 400 }), now);
  assert.equal(drop.label, "Watch");
  assert.ok(drop.reasons.some((r) => r.includes("down 75%")));
});

test("needs attention: payment problems first, then trials ending, then quiet gyms; own gym and cancelled skipped", () => {
  const list = needsAttention([
    gym({ id: "quiet", last_staff_login: day(30), checkins_14: 0, setup_done: 1, active_members: 0 }),
    gym({ id: "trial", status: "trial", trial_ends_at: new Date(now + 2 * 86_400_000).toISOString() }),
    gym({ id: "late", status: "past_due" }),
    gym({ id: "mine", status: "comped", checkins_14: 0 }),
    gym({ id: "gone", status: "cancelled" }),
    gym({ id: "fine" }),
    gym({ id: "full", active_members: 190, member_limit: 200 }),
  ], now);
  assert.deepEqual(list.map((x) => x.gym.id), ["late", "trial", "quiet", "full"]);
  assert.equal(list[1].why, "Trial ends in 2 days");
});

test("web addresses for new gyms are clean and unique", () => {
  assert.equal(slugify("Harbor Strength & Conditioning!"), "harbor-strength-conditioning");
  assert.equal(slugify("Café Fitness"), "cafe-fitness");
  assert.equal(slugify("!!!"), "gym");
  assert.equal(uniqueSlug("harbor", new Set()), "harbor");
  assert.equal(uniqueSlug("harbor", new Set(["harbor", "harbor-2"])), "harbor-3");
  assert.ok(RESERVED_SLUGS.has("admin") && RESERVED_SLUGS.has("platform"));
  assert.equal(suggestPlan(40), "starter");
  assert.equal(suggestPlan(150), "growth");
  assert.equal(suggestPlan(400), "pro");
});
