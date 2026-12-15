import { test } from "node:test";
import assert from "node:assert/strict";
import { keyFor, isService, isClassType, hasWorkouts, colorFor, fallbackColor, statusOf, statusFields, planCoversKey, memberCanSee, cleanColor } from "../src/lib/event-types.ts";

test("keys from names are short, safe and unique", () => {
  assert.equal(keyFor("Strength & Conditioning", []), "strength_conditioning");
  assert.equal(keyFor("Comp Class", ["comp_class"]), "comp_class_2");
  assert.equal(keyFor("Comp Class", ["comp_class", "comp_class_2"]), "comp_class_3");
  assert.equal(keyFor("Café Yoga!!", []), "cafe_yoga");
  assert.equal(keyFor("!!!", []), "type");
  assert.ok(keyFor("A really long class type name that keeps going", []).length <= 28);
});

test("built-in services vs class types, and who has daily workouts", () => {
  assert.ok(isService({ key: "pt", name: "PT" }));
  assert.ok(isService({ key: "recovery", name: "Recovery" }));
  assert.ok(isClassType({ key: "crossfit", name: "CrossFit" }));
  assert.ok(isService({ key: "massage", name: "Massage", type: "appointment" }));
  assert.ok(hasWorkouts({ key: "crossfit", name: "CrossFit" }));
  assert.ok(!hasWorkouts({ key: "open_gym", name: "Open Gym" }));
  assert.ok(hasWorkouts({ key: "open_gym", name: "Open Gym", workouts: true }));
  assert.ok(!hasWorkouts({ key: "comp", name: "Comp", workouts: false }));
  assert.ok(!hasWorkouts({ key: "pt", name: "PT", workouts: true }));
});

test("colors: the gym's pick, else built-in, else stable", () => {
  assert.equal(colorFor("crossfit", [{ key: "crossfit", name: "CrossFit", color: "#DC2626" }]), "#dc2626");
  assert.equal(colorFor("crossfit", []), "#2563eb");
  assert.equal(colorFor("comp_class", null), fallbackColor("comp_class"));
  assert.equal(fallbackColor("comp_class"), fallbackColor("comp_class"));
  assert.equal(cleanColor("red"), null);
});

test("status on / coming soon / off", () => {
  assert.equal(statusOf({ key: "a", name: "A", enabled: true }), "on");
  assert.equal(statusOf({ key: "a", name: "A", enabled: false, coming_soon: true }), "soon");
  assert.equal(statusOf({ key: "a", name: "A", enabled: false }), "off");
  assert.deepEqual(statusFields("soon"), { enabled: true, coming_soon: true });
  assert.deepEqual(statusFields("off"), { enabled: false, coming_soon: false });
});

test("plans: nothing ticked covers class types, never services", () => {
  const ps = [{ key: "comp", name: "Comp" }, { key: "massage", name: "Massage", type: "appointment" as const }];
  assert.ok(planCoversKey([], "comp", ps));
  assert.ok(!planCoversKey([], "massage", ps));
  assert.ok(!planCoversKey(null, "pt"));
  assert.ok(planCoversKey(["massage"], "massage", ps));
  assert.ok(!planCoversKey(["crossfit"], "comp", ps));
});

test("who sees an appointment type in the app", () => {
  assert.ok(memberCanSee("members", true));
  assert.ok(memberCanSee("plan", true));
  assert.ok(!memberCanSee("staff", true));
  assert.ok(!memberCanSee("anyone", true));
  assert.ok(memberCanSee("anyone", false));
  assert.ok(!memberCanSee("members", false));
});
