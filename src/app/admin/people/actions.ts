"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireContext, DESK, STAFF, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { normPhone } from "@/lib/utils";

type Result = { error?: string; ok?: string } | null;

const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  if (v === null) return undefined;
  const t = String(v).trim();
  return t === "" ? null : t;
};

function personPatch(fd: FormData) {
  const patch: Record<string, unknown> = {};
  for (const k of ["first_name", "last_name", "preferred_name", "email", "birthday", "gender", "address_line1", "city", "state", "postal_code", "emergency_name", "emergency_phone", "emergency_relation", "injury_note", "source", "status", "household_role"]) {
    const v = s(fd, k);
    if (v !== undefined) patch[k] = k === "email" && v ? v.toLowerCase() : v;
  }
  const phone = s(fd, "phone");
  if (phone !== undefined) patch.phone = normPhone(phone);
  if (fd.has("tags")) patch.tags = String(fd.get("tags") || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (fd.has("_consent")) {
    patch.email_opt_in = fd.get("email_opt_in") === "on";
    patch.sms_opt_in = fd.get("sms_opt_in") === "on";
  }
  return patch;
}

export async function createPerson(_: Result, fd: FormData): Promise<Result> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const patch = personPatch(fd);
  if (!patch.first_name) return { error: "First name is required." };
  if (patch.email) {
    const { data: dupe } = await supabase.from("people").select("id, first_name, last_name").eq("gym_id", ctx.gymId).ilike("email", String(patch.email)).is("archived_at", null).maybeSingle();
    if (dupe) return { error: `${dupe.first_name} ${dupe.last_name} already uses that email.` };
  }
  const now = new Date().toISOString();
  if (patch.email_opt_in) Object.assign(patch, { email_opt_in_at: now, email_opt_in_source: "staff_entry" });
  if (patch.sms_opt_in) Object.assign(patch, { sms_opt_in_at: now, sms_opt_in_source: "staff_entry" });
  if (patch.status === "active") patch.joined_on = now.slice(0, 10);
  const { data, error } = await supabase.from("people").insert({ ...patch, gym_id: ctx.gymId }).select("id").single();
  if (error) return { error: error.message };
  const hh = s(fd, "household_id");
  if (hh) await supabase.from("people").update({ household_id: hh }).eq("id", data.id);
  redirect(`/admin/people/${data.id}?created=1`);
}

export async function updatePerson(id: string, _: Result, fd: FormData): Promise<Result> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const patch = personPatch(fd);
  const { data: before } = await supabase.from("people").select("email_opt_in, sms_opt_in, status, joined_on").eq("id", id).single();
  const now = new Date().toISOString();
  if (patch.email_opt_in !== undefined && patch.email_opt_in !== before?.email_opt_in) Object.assign(patch, { email_opt_in_at: now, email_opt_in_source: "staff_entry" });
  if (patch.sms_opt_in !== undefined && patch.sms_opt_in !== before?.sms_opt_in) Object.assign(patch, { sms_opt_in_at: now, sms_opt_in_source: "staff_entry" });
  if (patch.status === "active" && !before?.joined_on) patch.joined_on = now.slice(0, 10);
  const { error } = await supabase.from("people").update(patch).eq("id", id).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath(`/admin/people/${id}`);
  return { ok: "Saved" };
}

export async function setArchived(id: string, archived: boolean) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  await supabase.from("people").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("gym_id", ctx.gymId);
  revalidatePath(`/admin/people/${id}`);
}

export async function addActivity(personId: string, _: Result, fd: FormData): Promise<Result> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const kind = String(fd.get("kind") || "note");
  const body = String(fd.get("body") || "").trim();
  if (!body) return { error: "Write something first." };
  const due = s(fd, "due_at");
  const { error } = await supabase.from("activities").insert({
    gym_id: ctx.gymId, person_id: personId, kind, body, created_by: ctx.userId,
    due_at: kind === "task" ? (due ? new Date(due + "T17:00:00").toISOString() : new Date().toISOString()) : null,
    assigned_to: kind === "task" ? (s(fd, "assigned_to") ?? ctx.userId) : null,
  });
  if (error) return { error: error.message };
  revalidatePath(`/admin/people/${personId}`);
  return { ok: kind === "task" ? "Task added" : "Saved" };
}

export async function toggleTask(id: string, personId: string, done: boolean) {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  await supabase.from("activities").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath(`/admin/people/${personId}`);
}

export async function mergeInto(keepId: string, _: Result, fd: FormData): Promise<Result> {
  await requireContext(ADMIN);
  const dupeId = String(fd.get("dupe_id") || "");
  if (!dupeId) return { error: "Pick the duplicate record." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("merge_people", { p_keep: keepId, p_dupe: dupeId });
  if (error) return { error: error.message };
  revalidatePath(`/admin/people/${keepId}`);
  return { ok: "Merged. The duplicate's history now lives on this profile." };
}

/* ---------------- Households ---------------- */
export async function createHousehold(personId: string) {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data: p } = await supabase.from("people").select("last_name, first_name").eq("id", personId).single();
  const { data: hh } = await supabase.from("households").insert({ gym_id: ctx.gymId, name: `${p?.last_name || p?.first_name} family`, payer_person_id: personId }).select("id").single();
  await supabase.from("people").update({ household_id: hh!.id, household_role: "adult" }).eq("id", personId);
  revalidatePath(`/admin/people/${personId}`);
}

export async function addToHousehold(householdId: string, personId: string, _: Result, fd: FormData): Promise<Result> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const existing = s(fd, "existing_id");
  if (existing) {
    const { error } = await supabase.from("people").update({ household_id: householdId }).eq("id", existing).eq("gym_id", ctx.gymId);
    if (error) return { error: error.message };
  } else {
    const first = s(fd, "first_name");
    if (!first) return { error: "Enter a first name or pick someone." };
    const role = s(fd, "household_role") ?? "child";
    const { data: parent } = await supabase.from("people").select("last_name, status").eq("id", personId).single();
    const { error } = await supabase.from("people").insert({
      gym_id: ctx.gymId, household_id: householdId, household_role: role, first_name: first,
      last_name: s(fd, "last_name") ?? parent?.last_name ?? "", birthday: s(fd, "birthday"),
      status: parent?.status === "active" ? "active" : "lead", email: s(fd, "email"), joined_on: new Date().toISOString().slice(0, 10),
      tags: role === "child" ? ["youth"] : [],
    });
    if (error) return { error: error.message };
  }
  revalidatePath(`/admin/people/${personId}`);
  return { ok: "Added to the family" };
}

export async function removeFromHousehold(memberId: string, personId: string) {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  await supabase.from("households").update({ payer_person_id: null }).eq("payer_person_id", memberId);
  await supabase.from("people").update({ household_id: null }).eq("id", memberId);
  revalidatePath(`/admin/people/${personId}`);
}

export async function setPayer(householdId: string, memberId: string, personId: string) {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  await supabase.from("households").update({ payer_person_id: memberId }).eq("id", householdId);
  revalidatePath(`/admin/people/${personId}`);
}

export async function renameHousehold(householdId: string, personId: string, fd: FormData) {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  await supabase.from("households").update({ name: String(fd.get("name") || "Family") }).eq("id", householdId);
  revalidatePath(`/admin/people/${personId}`);
}

/** The People list asks for the next rows as you scroll down. */
export async function loadMorePeople(f: import("@/lib/people-query").PeopleFilters, from: number): Promise<{ rows: import("@/lib/people-query").PersonRow[]; total: number } | { error: string }> {
  const ctx = await requireContext(DESK);
  const { queryPeople, toRow, PAGE_SIZE } = await import("@/lib/people-query");
  const { relDays, ageFrom } = await import("@/lib/utils");
  const supabase = await supabaseServer();
  const start = Math.max(0, Math.floor(Number(from) || 0));
  const { data, count, error } = await queryPeople(supabase, ctx.gymId, f, { from: start, to: start + PAGE_SIZE - 1 });
  if (error) return { error: error.message };
  return { rows: (data ?? []).map((p) => toRow(p, { relDays, ageFrom })), total: count ?? 0 };
}
