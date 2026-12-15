"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { programUsage } from "@/lib/event-usage";
import { parseTimes } from "@/lib/time";
import type { Program } from "@/lib/types";
import { cleanColor, keyFor, statusFields, asBooking, isService, LOCKED_KEYS, type Status } from "@/lib/event-types";

type R = { error?: string; ok?: string } | null;

const clip = (v: FormDataEntryValue | null, n: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const num = (v: FormDataEntryValue | null, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : d; };
const asStatus = (v: FormDataEntryValue | null): Status => (v === "soon" || v === "off" ? v : "on");

async function loadPrograms(gymId: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("gym_settings").select("programs").eq("gym_id", gymId).single();
  return { supabase, programs: ((data?.programs ?? []) as Program[]).map((p) => ({ ...p })) };
}
async function savePrograms(gymId: string, programs: Program[]) {
  const supabase = await supabaseServer();
  const { error } = await supabase.from("gym_settings").update({ programs }).eq("gym_id", gymId);
  if (!error) { revalidatePath("/admin", "layout"); revalidatePath("/app", "layout"); revalidatePath("/coach", "layout"); }
  return error;
}

/** Add or edit a class type (kind = "class") or a service plans can include (kind = "appointment"). */
export async function saveProgram(key: string | null, kind: "class" | "appointment", _: R, fd: FormData): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const { programs } = await loadPrograms(ctx.gymId);
  const name = clip(fd.get("name"), 40);
  if (!name) return { error: "Give it a name." };
  const dupe = programs.find((p) => p.key !== key && p.name.toLowerCase() === name.toLowerCase());
  if (dupe) return { error: `You already have "${dupe.name}". Pick another name.` };
  const fields = {
    name,
    color: cleanColor(fd.get("color")),
    blurb: clip(fd.get("blurb"), 160) || null,
    ...statusFields(asStatus(fd.get("status"))),
    ...(kind === "class" ? { workouts: fd.get("workouts") === "on" } : {}),
  };
  if (key) {
    const i = programs.findIndex((p) => p.key === key);
    if (i < 0) return { error: "That type isn't there any more. Reload the page." };
    programs[i] = { ...programs[i], ...fields };
  } else {
    const newKey = keyFor(name, programs.map((p) => p.key));
    programs.push({ key: newKey, ...fields, custom: true, type: kind });
  }
  const error = await savePrograms(ctx.gymId, programs);
  return error ? { error: error.message } : { ok: key ? "Saved." : `Added ${name}.` };
}

export async function removeProgram(key: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (LOCKED_KEYS.includes(key)) return { error: "Foundations is built in. Turn it off instead." };
  const { programs } = await loadPrograms(ctx.gymId);
  const p = programs.find((x) => x.key === key);
  if (!p) return { ok: "Removed." };
  const u = await programUsage(ctx.gymId, key);
  if (u.total) {
    const bits = [u.classes && `${u.classes} weekly class${u.classes === 1 ? "" : "es"}`, u.sessions && `${u.sessions} class date${u.sessions === 1 ? "" : "s"}`,
      u.workouts && `${u.workouts} workout${u.workouts === 1 ? "" : "s"}`, u.plans && `${u.plans} plan${u.plans === 1 ? "" : "s"}`,
      u.appts && `${u.appts} appointment type${u.appts === 1 ? "" : "s"}`].filter(Boolean);
    return { error: `${p.name} is used by ${bits.join(", ")}. Set it to Off to hide it instead.` };
  }
  const error = await savePrograms(ctx.gymId, programs.filter((x) => x.key !== key));
  return error ? { error: error.message } : { ok: `Removed ${p.name}.` };
}

/** Add or edit an appointment type (a bookable calendar in the resources table). */
export async function saveAppointmentType(id: string | null, _: R, fd: FormData): Promise<R> {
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
  const name = clip(fd.get("name"), 60);
  if (!name) return { error: "Give it a name." };
  const booking = asBooking(fd.get("booking"));

  // Which service covers it on plans: an existing one, or a new one named after this type.
  let planKey: string | null = null;
  if (booking === "plan") {
    const pick = String(fd.get("plan_key") || "");
    const { programs } = await loadPrograms(ctx.gymId);
    if (pick && pick !== "__new" && programs.some((p) => p.key === pick && isService(p))) planKey = pick;
    else {
      const same = programs.find((p) => isService(p) && p.name.toLowerCase() === name.toLowerCase());
      if (same) planKey = same.key;
      else {
        planKey = keyFor(name, programs.map((p) => p.key));
        programs.push({ key: planKey, name, enabled: true, custom: true, type: "appointment", color: cleanColor(fd.get("color")) });
        const error = await savePrograms(ctx.gymId, programs);
        if (error) return { error: error.message };
      }
    }
  }

  const { data: old } = id ? await supabase.from("resources").select("kind").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle() : { data: null };
  // kind drives the intro funnel (intro page, intro stats) and a few built-in messages.
  const kind = booking === "anyone" ? "intro"
    : old && old.kind !== "intro" ? old.kind
    : planKey === "pt" || planKey === "recovery" ? planKey : "other";
  const row = {
    gym_id: ctx.gymId, kind, name, booking, plan_key: planKey, color: cleanColor(fd.get("color")),
    description: clip(fd.get("description"), 300) || null,
    staff_person_id: String(fd.get("staff_person_id") || "") || null,
    slot_minutes: num(fd.get("slot_minutes"), 30), buffer_minutes: Math.max(0, Number(fd.get("buffer_minutes")) || 0),
    min_notice_minutes: Math.max(0, Number(fd.get("min_notice_minutes")) || 0), max_per_day: num(fd.get("max_per_day"), 1),
    hours: fd.get("use_gym_hours") === "on" || !custom ? null : hours, is_active: fd.get("is_active") === "on",
  };
  if (row.slot_minutes < 5 || row.slot_minutes > 240) return { error: "Length should be between 5 and 240 minutes." };
  const { error } = id ? await supabase.from("resources").update(row).eq("id", id).eq("gym_id", ctx.gymId) : await supabase.from("resources").insert(row);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings/types"); revalidatePath("/admin/schedule"); revalidatePath("/app/book");
  return { ok: id ? "Saved." : `Added ${name}.` };
}

/** Remove an appointment type nobody has booked; booked ones can only be turned off (keeps history). */
export async function removeAppointmentType(id: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const { count } = await supabaseAdmin().from("appointments").select("id", { count: "exact", head: true }).eq("resource_id", id);
  if (count) return { error: `It has ${count} booking${count === 1 ? "" : "s"} on record. Untick "Open for booking" to hide it instead.` };
  const { error } = await supabase.from("resources").delete().eq("id", id).eq("gym_id", ctx.gymId);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings/types"); revalidatePath("/admin/schedule");
  return { ok: "Removed." };
}
