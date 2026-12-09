import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate, parseLeadPayload, utmFrom, sourceFrom, smsSegments } from "../src/lib/crm-text.ts";

test("templates fill merge fields and tidy blanks", () => {
  assert.equal(renderTemplate("Hi {first_name}, see you {intro_day} at {intro_time}!", { first_name: "Ana", intro_day: "Tue, Dec 9", intro_time: "6:00 PM" }), "Hi Ana, see you Tue, Dec 9 at 6:00 PM!");
  assert.equal(renderTemplate("Hi {first_name} , thanks {unknown}.", { first_name: "Bo" }), "Hi Bo, thanks.");
});

test("sms segments", () => {
  assert.equal(smsSegments("a".repeat(160)), 1);
  assert.equal(smsSegments("a".repeat(161)), 2);
  assert.equal(smsSegments("🎉".repeat(10)), 1);
});

test("Zapier style payload", () => {
  const p = parseLeadPayload({ "Full Name": "Lana Del Ray", Email: "lana@x.com", "Phone Number": "+1 424 555 0101", utm_source: "ig", "Agree to texts": "Yes" });
  assert.equal(p.name, "Lana Del Ray");
  assert.equal(p.email, "lana@x.com");
  assert.equal(p.phone, "+1 424 555 0101");
  assert.equal(p.utm.source, "ig");
  assert.equal(p.sms_opt_in, true);
});

test("Meta lead ad field_data payload", () => {
  const p = parseLeadPayload({ leadgen_id: "123", ad_id: "9", field_data: [{ name: "first_name", values: ["Zed"] }, { name: "email", values: ["z@x.com"] }, { name: "phone_number", values: ["4245550199"] }] });
  assert.equal(p.first_name, "Zed");
  assert.equal(p.email, "z@x.com");
  assert.equal(p.phone, "4245550199");
  assert.equal(p.external_id, "123");
  assert.equal(p.source, "Facebook lead ad");
});

test("utm + source guess", () => {
  const u = utmFrom(new URLSearchParams("utm_source=instagram&utm_campaign=dec&x=1"));
  assert.deepEqual(u, { source: "instagram", campaign: "dec" });
  assert.equal(sourceFrom(u), "Instagram");
  assert.equal(sourceFrom({}, "https://www.google.com/"), "Google");
  assert.equal(sourceFrom({}), "Website form");
});
