"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireContext, ADMIN, DESK, STAFF } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { deliverPending } from "@/lib/notify";
import { parseTimes, zonedTime, addDays } from "@/lib/time";

type R = { error?: string; ok?: string };
const done = (ok: string): R => { revalidatePath("/admin/schedule", "layout"); revalidatePath("/coach", "layout"); revalidatePath("/app", "layout"); return { ok }; };
const deliverSoon = (g: string) => after(async () => { try { await deliverPending(g); } catch (e) { console.error(e); } });
const num = (v: FormDataEntryValue | null, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : d; };

/** Quick add: one program, several days, several times -> one weekly template per day/time. */

/** Optional age range for youth classes: both empty = any age. */
function ages(fd: FormData): { min_age: number | null; max_age: number | null } | { error: string } {
  const a = String(fd.get("min_age") ?? "").trim(), b = String(fd.get("max_age") ?? "").trim();
  const min = a ? Number(a) : null, max = b ? Number(b) : null;
  if ((min != null && (!Number.isInteger(min) || min < 1 || min > 99)) || (max != null && (!Number.isInteger(max) || max < 1 || max > 99))) return { error: "Ages should be whole numbers, like 7 and 11." };
  if (min != null && max != null && min > max) return { error: "The youngest age should be lower than the oldest." };
  return { min_age: min, max_age: max };
}

export async function addTemplates(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const program = String(fd.get("program_key") || "");
  const name = String(fd.get("name") || "").trim() || ctx.settings.programs.find((p) => p.key === program)?.name || "Class";
  const days = fd.getAll("days").map(Number).filter((d) => d >= 1 && d <= 7);
  const { times, bad } = parseTimes(String(fd.get("times") || ""));
  if (!program) return { error: "Pick a program." };
  if (!days.length) return { error: "Pick at least one day." };
  if (bad.length) return { error: `I couldn't read: ${bad.join(", ")}. Try times like 6, 6:30am or 5:30pm.` };
  if (!times.length) return { error: "Add at least one start time." };
  const coach_ids = fd.getAll("coach_ids").map(String).filter(Boolean);
  const ag = ages(fd);
  if ("error" in ag) return ag;
  const rows = days.flatMap((weekday) => times.map((t) => ({
    gym_id: ctx.gymId, program_key: program, name, weekday, start_time: t, ...ag,
    duration_min: num(fd.get("duration_min"), 60), capacity: num(fd.get("capacity"), 16),
    room: String(fd.get("room") || "").trim() || null, coach_ids,
    starts_on: String(fd.get("starts_on") || "") || new Date().toISOString().slice(0, 10),
  })));
  const { error } = await supabase.from("class_templates").insert(rows);
  if (error) return { error: error.message };
  await supabase.rpc("generate_sessions", { p_gym: ctx.gymId });
  return done(`Added ${rows.length} weekly class${rows.length === 1 ? "" : "es"}. They repeat every week.`);
}

export async function updateTemplate(id: string, _: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { times, bad } = parseTimes(String(fd.get("start_time") || ""));
  if (bad.length || times.length !== 1) return { error: "Enter one start time, like 6:00am." };
  const ag = ages(fd);
  if ("error" in ag) return ag;
  const { error } = await supabase.from("class_templates").update({ ...ag,
    name: String(fd.get("name") || "").trim() || "Class", start_time: times[0],
    duration_min: num(fd.get("duration_min"), 60), capacity: num(fd.get("capacity"), 16),
    room: String(fd.get("room") || "").trim() || null, coach_ids: fd.getAll("coach_ids").map(String).filter(Boolean),
  }).eq("id", id).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  const { error: e2 } = await supabase.rpc("apply_template", { p_template: id });
  if (e2) return { error: e2.message };
  deliverSoon(ctx.gymId);
  return done("Saved. Upcoming classes were updated too (except ones you changed by hand).");
}

export async function endTemplate(id: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("end_template", { p_template: id });
  if (error) return { error: error.message };
  deliverSoon(ctx.gymId);
  return done(`Removed. ${data ?? 0} upcoming date${data === 1 ? "" : "s"} taken off the schedule (anyone booked was told).`);
}

export async function addOneOff(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const date = String(fd.get("date") || "");
  const { times } = parseTimes(String(fd.get("time") || ""));
  const program = String(fd.get("program_key") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || times.length !== 1 || !program) return { error: "Pick a program, a date and one start time." };
  const start = zonedTime(date, times[0], tz);
  const dur = num(fd.get("duration_min"), 60);
  const ag = ages(fd);
  if ("error" in ag) return ag;
  const { error } = await supabase.from("class_sessions").insert({ ...ag,
    gym_id: ctx.gymId, local_date: date, program_key: program,
    name: String(fd.get("name") || "").trim() || ctx.settings.programs.find((p) => p.key === program)?.name || "Class",
    starts_at: start.toISOString(), ends_at: new Date(start.getTime() + dur * 60000).toISOString(),
    capacity: num(fd.get("capacity"), 16), room: String(fd.get("room") || "").trim() || null,
    coach_ids: fd.getAll("coach_ids").map(String).filter(Boolean), is_modified: true,
    note: String(fd.get("note") || "").trim() || null,
  });
  if (error) return { error: error.message };
  return done("Class added.");
}

export async function cancelSession(id: string, reason: string): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("cancel_session", { p_session: id, p_reason: reason.trim() });
  if (error) return { error: error.message };
  deliverSoon(ctx.gymId);
  return done(data ? `Class cancelled. ${data} ${data === 1 ? "person was" : "people were"} told and their credits are back.` : "Class cancelled.");
}
export async function restoreSession(id: string): Promise<R> {
  await requireContext(DESK);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("restore_session", { p_session: id });
  return error ? { error: error.message } : done("Class is back on. Earlier bookings stay cancelled; people can book again.");
}

export async function updateSession(id: string, patch: { capacity?: number; coach_ids?: string[]; note?: string; room?: string; name?: string; date?: string; time?: string; duration_min?: number }): Promise<R> {
  const ctx = await requireContext(DESK);
  const supabase = await supabaseServer();
  const p: Record<string, unknown> = {};
  if (patch.capacity) p.capacity = Math.max(1, Math.round(patch.capacity));
  if (patch.coach_ids) p.coach_ids = patch.coach_ids;
  if (patch.note !== undefined) p.note = patch.note;
  if (patch.room !== undefined) p.room = patch.room;
  if (patch.name) p.name = patch.name;
  if (patch.date && patch.time) {
    const { times } = parseTimes(patch.time);
    if (times.length !== 1) return { error: "Enter one start time, like 6:00am." };
    const start = zonedTime(patch.date, times[0], ctx.settings.contact.timezone || "America/Los_Angeles");
    p.starts_at = start.toISOString();
    p.ends_at = new Date(start.getTime() + (patch.duration_min ?? 60) * 60000).toISOString();
  }
  const { data, error } = await supabase.rpc("update_session", { p_session: id, p_patch: p });
  if (error) return { error: error.message };
  if ((data as { promoted?: number })?.promoted) deliverSoon(ctx.gymId);
  const n = (data as { promoted?: number })?.promoted ?? 0;
  return done(n ? `Saved. ${n} ${n === 1 ? "person moved" : "people moved"} up from the waitlist and got a text.` : "Saved.");
}

export async function addClosure(_: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const day = String(fd.get("day") || ""), reason = String(fd.get("reason") || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !reason) return { error: "Pick a date and give a short reason (members see it)." };
  const { data, error } = await supabase.rpc("add_closure", { p_gym: ctx.gymId, p_day: day, p_reason: reason });
  if (error) return { error: error.message };
  deliverSoon(ctx.gymId);
  const r = data as { classes: number; people: number };
  return done(`Closed. ${r.classes} class${r.classes === 1 ? "" : "es"} cancelled and ${r.people} ${r.people === 1 ? "person" : "people"} notified.`);
}
export async function removeClosure(day: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("remove_closure", { p_gym: ctx.gymId, p_day: day });
  return error ? { error: error.message } : done("Reopened. Classes that day are back on the schedule.");
}

export async function requestSub(sessionId: string, note: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  if (!ctx.personId) return { error: "Your login isn't linked to a staff profile yet. Ask the owner to link it in Staff." };
  const { data: open } = await supabase.from("sub_requests").select("id").eq("session_id", sessionId).eq("status", "open").maybeSingle();
  if (open) return { ok: "Already asked. You'll get a notice when someone covers it." };
  const { error } = await supabase.from("sub_requests").insert({ gym_id: ctx.gymId, session_id: sessionId, coach_person_id: ctx.personId, note: note.trim() || null });
  return error ? { error: error.message } : done("Sub request sent. Other coaches and the owner can see it.");
}
export async function withdrawSub(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("sub_requests").update({ status: "withdrawn", resolved_at: new Date().toISOString() }).eq("id", id).eq("status", "open");
  return error ? { error: error.message } : done("Request withdrawn.");
}
export async function coverSub(id: string, coachPersonId?: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const who = coachPersonId && DESK.includes(ctx.role) ? coachPersonId : ctx.personId;
  if (!who) return { error: "Your login isn't linked to a staff profile yet." };
  const { error } = await supabase.rpc("cover_sub_request", { p_request: id, p_coach: who });
  if (error) return { error: error.message };
  deliverSoon(ctx.gymId);
  return done("Covered. The class now shows the new coach.");
}

/** Appointment types: Recovery Room, PT, intros. */
export async function saveResource(id: string | null, _: R | null, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const hours: Record<string, string[][]> = {};
  let custom = false, badDay = "";
  for (const k of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
    const raw = String(fd.get(`hours_${k}`) || "").trim();
    if (!raw) { hours[k] = []; continue; }
    custom = true;
    const wins = raw.split(",").map((w) => w.trim()).filter(Boolean).map((w) => w.split(/\s*(?:-|–|to)\s*/).map((x) => parseTimes(x).times[0]));
    if (wins.some((w) => w.length !== 2 || !w[0] || !w[1] || w[0] >= w[1])) badDay = k;
    hours[k] = wins as string[][];
  }
  if (badDay) return { error: `Hours for ${badDay} should look like "6am-10am, 4pm-7pm".` };
  const row = {
    gym_id: ctx.gymId, kind: String(fd.get("kind")), name: String(fd.get("name") || "").trim(),
    description: String(fd.get("description") || "").trim() || null,
    staff_person_id: String(fd.get("staff_person_id") || "") || null,
    slot_minutes: num(fd.get("slot_minutes"), 30), buffer_minutes: Math.max(0, Number(fd.get("buffer_minutes")) || 0),
    min_notice_minutes: Math.max(0, Number(fd.get("min_notice_minutes")) || 0), max_per_day: num(fd.get("max_per_day"), 1),
    hours: fd.get("use_gym_hours") === "on" || !custom ? null : hours, is_active: fd.get("is_active") === "on",
  };
  if (!row.name) return { error: "Give it a name." };
  const { error } = id ? await supabase.from("resources").update(row).eq("id", id).eq("gym_id", ctx.gymId) : await supabase.from("resources").insert(row);
  return error ? { error: error.message } : done("Saved.");
}

export async function setFoundations(personId: string, status: "required" | "complete" | "exempt" | "not_required"): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_foundations", { p_person: personId, p_status: status });
  revalidatePath(`/admin/people/${personId}`);
  return error ? { error: error.message } : done({ required: "Foundations is now required.", complete: "Marked Foundations complete.", exempt: "Marked exempt. They can book regular classes.", not_required: "Foundations not required." }[status]);
}

/** Copy this week's one-off classes is rarely needed; templates repeat. This copies a single day's templates to other days. */
export async function copyDay(fromWeekday: number, toWeekdays: number[]): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { data: src } = await supabase.from("class_templates").select("program_key, name, start_time, duration_min, capacity, room, coach_ids")
    .eq("gym_id", ctx.gymId).eq("weekday", fromWeekday).eq("is_active", true);
  if (!src?.length) return { error: "That day has no weekly classes to copy." };
  const { data: existing } = await supabase.from("class_templates").select("weekday, start_time, program_key").eq("gym_id", ctx.gymId).eq("is_active", true).in("weekday", toWeekdays);
  const have = new Set((existing ?? []).map((e) => `${e.weekday}|${e.start_time}|${e.program_key}`));
  const rows = toWeekdays.flatMap((w) => src.filter((s) => !have.has(`${w}|${s.start_time}|${s.program_key}`)).map((s) => ({ ...s, gym_id: ctx.gymId, weekday: w, starts_on: addDays(new Date().toISOString().slice(0, 10), 0) })));
  if (!rows.length) return { ok: "Those days already have the same classes." };
  const { error } = await supabase.from("class_templates").insert(rows);
  if (error) return { error: error.message };
  await supabase.rpc("generate_sessions", { p_gym: ctx.gymId });
  return done(`Copied ${rows.length} class${rows.length === 1 ? "" : "es"}.`);
}

/** Next 7 days of classes, for the "Book a class" picker on a profile. */
export async function upcomingClasses() {
  const ctx = await requireContext(STAFF);
  const supabase = await supabaseServer();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const { data } = await supabase.from("class_sessions").select("id, name, starts_at, booked_count, capacity").eq("gym_id", ctx.gymId).eq("status", "scheduled")
    .gte("starts_at", new Date().toISOString()).lte("starts_at", new Date(Date.now() + 8 * 86400000).toISOString()).order("starts_at").limit(200);
  const f = (d: string) => new Date(d).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz });
  return (data ?? []).map((s) => ({ id: s.id, label: `${f(s.starts_at)} · ${s.name} (${s.booked_count}/${s.capacity})` }));
}
