"use server";
import { after } from "next/server";
import { requireContext } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { deliverPending } from "@/lib/notify";
import { tzOf } from "@/lib/schedule";

/**
 * "Invite a friend to class": a member who is booked into a class can invite other members of the gym.
 * The friend gets a notification (push when they turned it on, and always on their Home screen) that opens
 * the class so they can book it themselves. Names shown are first name + last initial only.
 */
export type Classmate = { id: string; name: string; initials: string; status: "ok" | "booked" | "invited"; fav?: boolean };
const MEMBER_STATUSES = ["active", "trial", "frozen", "past_due"];
const MAX_PER_CLASS = 10;

const short = (first: string | null, last: string | null) => [ (first ?? "").trim(), last?.trim() ? `${last.trim()[0]}.` : "" ].filter(Boolean).join(" ") || "Member";
const inits = (first: string | null, last: string | null) => (((first ?? "")[0] ?? "") + ((last ?? "")[0] ?? "")).toUpperCase() || "?";
const inviteUrl = (day: string, sessionId: string) => `/app/schedule?d=${day}&c=${sessionId}`;

/** Checks the person asking is booked into this (future) class of their gym. Returns the class, or a reason. */
async function myClass(sessionId: string) {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Only members can invite friends." } as const;
  const supabase = await supabaseServer();
  const { data: s } = await supabase.from("class_sessions").select("id, gym_id, name, starts_at, local_date, status").eq("id", sessionId).eq("gym_id", ctx.gymId).maybeSingle();
  if (!s || s.status !== "scheduled") return { error: "That class isn't on the schedule." } as const;
  if (new Date(s.starts_at) <= new Date()) return { error: "That class has already started." } as const;
  const { data: mine } = await supabase.from("bookings").select("id").eq("session_id", sessionId).eq("person_id", ctx.personId).in("status", ["booked", "waitlisted"]).maybeSingle();
  if (!mine) return { error: "Book the class first, then invite a friend." } as const;
  return { ctx, s } as const;
}

async function familyIds(personId: string) {
  const admin = supabaseAdmin();
  const { data: me } = await admin.from("people").select("household_id").eq("id", personId).single();
  if (!me?.household_id) return [personId];
  const { data } = await admin.from("people").select("id").eq("household_id", me.household_id);
  return (data ?? []).map((r) => r.id as string);
}

/** Search the gym's members by name to invite (at least 2 letters). */
export async function findClassmates(sessionId: string, q: string): Promise<{ error?: string; people?: Classmate[] }> {
  const m = await myClass(sessionId);
  if ("error" in m) return { error: m.error };
  const text = q.trim().replace(/[%_,()]/g, " ").slice(0, 40);
  if (text.length < 2) return { people: [] };
  const admin = supabaseAdmin();
  const words = text.split(/\s+/).filter(Boolean).slice(0, 2);
  let query = admin.from("people").select("id, first_name, last_name").eq("gym_id", m.ctx.gymId).in("status", MEMBER_STATUSES).is("archived_at", null);
  query = words.length > 1
    ? query.ilike("first_name", `${words[0]}%`).ilike("last_name", `${words[1]}%`)
    : query.or(`first_name.ilike.${words[0]}%,last_name.ilike.${words[0]}%,preferred_name.ilike.${words[0]}%`);
  const { data: found } = await query.order("first_name").limit(12);
  const fam = new Set(await familyIds(m.ctx.personId!));
  const list = (found ?? []).filter((p) => !fam.has(p.id)).slice(0, 8);
  return { people: await withStatus(sessionId, m.s.local_date, m.ctx.personId!, list) };
}

type PersonRow = { id: string; first_name: string | null; last_name: string | null };
/** Adds "already booked" / "invited" / favorite marks to a list of people for this class. */
async function withStatus(sessionId: string, day: string, me: string, list: PersonRow[]): Promise<Classmate[]> {
  if (!list.length) return [];
  const admin = supabaseAdmin();
  const ids = list.map((p) => p.id);
  const [{ data: booked }, { data: invited }, { data: favs }] = await Promise.all([
    admin.from("bookings").select("person_id").eq("session_id", sessionId).in("person_id", ids).in("status", ["booked", "attended", "waitlisted"]),
    admin.from("notifications").select("person_id").eq("kind", "class_invite").eq("url", inviteUrl(day, sessionId)).in("person_id", ids),
    admin.from("invite_favorites").select("favorite_id").eq("person_id", me).in("favorite_id", ids),
  ]);
  const b = new Set((booked ?? []).map((r) => r.person_id)), inv = new Set((invited ?? []).map((r) => r.person_id)), f = new Set((favs ?? []).map((r) => r.favorite_id));
  return list.map((p) => ({ id: p.id, name: short(p.first_name, p.last_name), initials: inits(p.first_name, p.last_name), status: b.has(p.id) ? "booked" : inv.has(p.id) ? "invited" : "ok", fav: f.has(p.id) }));
}

/** Your favorites list for the invite sheet (shown before you type), with this class's booked/invited marks. */
export async function myInviteFavorites(sessionId: string): Promise<{ error?: string; people?: Classmate[] }> {
  const m = await myClass(sessionId);
  if ("error" in m) return { error: m.error };
  const admin = supabaseAdmin();
  const { data: favs } = await admin.from("invite_favorites").select("favorite_id").eq("person_id", m.ctx.personId!).eq("gym_id", m.ctx.gymId).limit(60);
  const ids = (favs ?? []).map((r) => r.favorite_id as string);
  if (!ids.length) return { people: [] };
  const { data: found } = await admin.from("people").select("id, first_name, last_name").eq("gym_id", m.ctx.gymId).in("id", ids).in("status", MEMBER_STATUSES).is("archived_at", null).order("first_name");
  return { people: await withStatus(sessionId, m.s.local_date, m.ctx.personId!, found ?? []) };
}

/** Star / unstar a member in your invite favorites. */
export async function setInviteFavorite(personId: string, on: boolean): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Only members can keep favorites." };
  const admin = supabaseAdmin();
  if (!on) {
    await admin.from("invite_favorites").delete().eq("person_id", ctx.personId).eq("favorite_id", personId);
    return { ok: true };
  }
  if (personId === ctx.personId) return { error: "That's you!" };
  const { data: friend } = await admin.from("people").select("id, gym_id, status, archived_at").eq("id", personId).maybeSingle();
  if (!friend || friend.gym_id !== ctx.gymId || friend.archived_at || !MEMBER_STATUSES.includes(friend.status)) return { error: "You can only add members of this gym." };
  const { count } = await admin.from("invite_favorites").select("person_id", { count: "exact", head: true }).eq("person_id", ctx.personId);
  if ((count ?? 0) >= 60) return { error: "Your favorites list is full (60). Remove someone first." };
  const { error } = await admin.from("invite_favorites").upsert({ gym_id: ctx.gymId, person_id: ctx.personId, favorite_id: personId }, { onConflict: "person_id,favorite_id", ignoreDuplicates: true });
  if (error) return { error: "Couldn't save that favorite. Please try again." };
  return { ok: true };
}

/** Send the invite: a notification to the friend that opens this class. */
export async function inviteToClass(sessionId: string, personId: string): Promise<{ ok?: boolean; error?: string }> {
  const m = await myClass(sessionId);
  if ("error" in m) return { error: m.error };
  const { ctx, s } = m;
  const admin = supabaseAdmin();
  const { data: friend } = await admin.from("people").select("id, gym_id, status, archived_at").eq("id", personId).maybeSingle();
  if (!friend || friend.gym_id !== ctx.gymId || friend.archived_at || !MEMBER_STATUSES.includes(friend.status)) return { error: "You can only invite members of this gym." };
  if ((await familyIds(ctx.personId!)).includes(personId)) return { error: "Book them in yourself from the Schedule." };
  const url = inviteUrl(s.local_date, sessionId);
  const { data: already } = await admin.from("notifications").select("id").eq("kind", "class_invite").eq("url", url).eq("person_id", personId).limit(1);
  if (already?.length) return { ok: true };
  const { data: booked } = await admin.from("bookings").select("id").eq("session_id", sessionId).eq("person_id", personId).in("status", ["booked", "attended", "waitlisted"]).limit(1);
  if (booked?.length) return { error: "They're already booked. See you both there!" };
  const { data: me } = await admin.from("people").select("first_name, last_name, preferred_name").eq("id", ctx.personId!).single();
  const { count } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("kind", "class_invite").eq("url", url).like("body", `%${short(me?.preferred_name || me?.first_name || null, me?.last_name ?? null)}%`);
  if ((count ?? 0) >= MAX_PER_CLASS) return { error: `You've invited ${MAX_PER_CLASS} people to this class already.` };
  const from = short(me?.preferred_name || me?.first_name || null, me?.last_name ?? null);
  const when = new Date(s.starts_at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: tzOf(ctx) });
  const { error } = await admin.from("notifications").insert({
    gym_id: ctx.gymId, person_id: personId, kind: "class_invite",
    title: `${from} invited you to class`, body: `${s.name}, ${when}. ${from} is going. Tap to book your spot.`, url, channels: ["push"],
  });
  if (error) return { error: "Couldn't send the invite. Please try again." };
  const gymId = ctx.gymId;
  after(async () => { try { await deliverPending(gymId); } catch (e) { console.error("deliverPending", e); } });
  return { ok: true };
}

/** Me > Notifications: send yourself a sample class invite (push + Home card) to see how it looks. Limited to 3 an hour. */
export async function sendTestInvite(): Promise<{ ok?: boolean; error?: string; pushed?: boolean }> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Your login isn't linked to a member profile yet." };
  const admin = supabaseAdmin();
  const { count } = await admin.from("notifications").select("id", { count: "exact", head: true })
    .eq("person_id", ctx.personId).eq("kind", "class_invite_test").gte("created_at", new Date(Date.now() - 3600000).toISOString());
  if ((count ?? 0) >= 3) return { error: "That's 3 tests this hour. Try again later." };
  const { data: s } = await admin.from("class_sessions").select("id, name, starts_at, local_date").eq("gym_id", ctx.gymId).eq("status", "scheduled")
    .gt("starts_at", new Date().toISOString()).order("starts_at").limit(1).maybeSingle();
  const when = s ? new Date(s.starts_at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: tzOf(ctx) }) : "";
  const { error } = await admin.from("notifications").insert({
    gym_id: ctx.gymId, person_id: ctx.personId, kind: "class_invite_test",
    title: "Test: a friend invited you to class",
    body: s ? `${s.name}, ${when}. This is what an invite looks like. Tap to open the class.` : "This is what an invite looks like.",
    url: s ? inviteUrl(s.local_date, s.id) : "/app/schedule", channels: ["push"],
  });
  if (error) return { error: "Couldn't send the test. Please try again." };
  await deliverPending(ctx.gymId);
  const { data: subs } = await admin.from("push_subscriptions").select("id").eq("user_id", ctx.userId).limit(1);
  return { ok: true, pushed: !!subs?.length };
}
