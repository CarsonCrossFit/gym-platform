"use server";
import { revalidatePath } from "next/cache";
import { PAIN_AREAS } from "@/lib/pain";
import { requireContext, STAFF } from "@/lib/context";
import { after } from "next/server";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { deliverPending } from "@/lib/notify";
import type { BoardComment } from "@/components/workouts/leaderboard";

type R = { error?: string; ok?: string };
const ymd = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const int = (v: FormDataEntryValue | null, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };

// ---------------------------------------------------------------------
// Fist bumps and comments on leaderboard scores
// ---------------------------------------------------------------------
async function scoreGym(scoreId: string) {
  const supabase = await supabaseServer();
  // Members can't read other people's scores directly; the leaderboard function is the way in, so look the gym up from the workout.
  const { data } = await supabase.rpc("score_gym", { p_score: scoreId });
  return (data as string | null) ?? null;
}

export async function toggleBump(scoreId: string, on: boolean): Promise<R> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Your login isn't linked to a member profile yet." };
  const supabase = await supabaseServer();
  if (on) {
    const gym = await scoreGym(scoreId);
    if (!gym) return { error: "That score isn't available." };
    const { error } = await supabase.from("score_bumps").upsert({ score_id: scoreId, person_id: ctx.personId, gym_id: gym }, { onConflict: "score_id,person_id", ignoreDuplicates: true });
    if (error) return { error: "Couldn't send the fist bump." };
  } else {
    await supabase.from("score_bumps").delete().eq("score_id", scoreId).eq("person_id", ctx.personId);
  }
  return { ok: "ok" };
}

/** Post a comment on a leaderboard score, or a reply to a comment (parentId). The person replied to gets a notification. */
export async function addComment(scoreId: string, body: string, parentId?: string | null): Promise<R & { comment?: BoardComment }> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Your login isn't linked to a member profile yet." };
  const text = body.trim().slice(0, 280);
  if (!text) return { error: "Write something first." };
  const gym = await scoreGym(scoreId);
  if (!gym) return { error: "That score isn't available." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("score_comments").insert({ score_id: scoreId, person_id: ctx.personId, gym_id: gym, body: text, parent_id: parentId || null }).select("id, parent_id").single();
  if (error || !data) return { error: "Couldn't post the comment." };
  const { data: me } = await supabase.from("people").select("first_name, preferred_name, last_name").eq("id", ctx.personId).single();
  const name = me ? `${me.preferred_name?.trim() || me.first_name}${me.last_name?.trim() ? ` ${me.last_name.trim()[0]}.` : ""}` : "You";
  if (data.parent_id) {
    const myId = ctx.personId;
    after(async () => {
      try {
        const admin = supabaseAdmin();
        const { data: parent } = await admin.from("score_comments").select("person_id, workout_scores(workouts(day, program_key))").eq("id", data.parent_id).single();
        const to = parent?.person_id as string | undefined;
        if (!to || to === myId) return;
        const wk = (parent as unknown as { workout_scores?: { workouts?: { day: string; program_key: string } } }).workout_scores?.workouts;
        await admin.from("notifications").insert({
          gym_id: gym, person_id: to, kind: "comment_reply", title: `${name} replied to your comment`, body: text.slice(0, 140),
          url: wk ? `/app/workout?day=${wk.day}&program=${wk.program_key}` : "/app/workout", channels: ["push"],
        });
        await deliverPending(gym);
      } catch (e) { console.error("comment reply notify", e); }
    });
  }
  return { ok: "Posted.", comment: { id: data.id, parent_id: data.parent_id ?? null, name, body: text, mine: true, likes: 0, liked: false } };
}

/** Like / unlike a comment on the leaderboard. */
export async function toggleCommentLike(commentId: string, on: boolean): Promise<R> {
  const ctx = await requireContext();
  if (!ctx.personId) return { error: "Your login isn't linked to a member profile yet." };
  const supabase = await supabaseServer();
  if (on) {
    const { data: c } = await supabase.from("score_comments").select("gym_id").eq("id", commentId).maybeSingle();
    if (!c) return { error: "That comment isn't there anymore." };
    const { error } = await supabase.from("comment_likes").upsert({ comment_id: commentId, person_id: ctx.personId, gym_id: c.gym_id }, { onConflict: "comment_id,person_id", ignoreDuplicates: true });
    if (error) return { error: "Couldn't like that comment." };
  } else {
    await supabase.from("comment_likes").delete().eq("comment_id", commentId).eq("person_id", ctx.personId);
  }
  return { ok: "ok" };
}

export async function deleteComment(id: string): Promise<R> {
  await requireContext();
  const supabase = await supabaseServer();
  const { error } = await supabase.from("score_comments").delete().eq("id", id);
  return error ? { error: error.message } : { ok: "Deleted." };
}

// ---------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------
const refreshCh = () => { for (const p of ["/admin/workouts/challenges", "/coach/workouts/challenges", "/app/challenges", "/app", "/tv"]) revalidatePath(p); };

export async function saveChallenge(_: R | null, fd: FormData): Promise<R | null> {
  const ctx = await requireContext(STAFF);
  const name = String(fd.get("name") ?? "").trim();
  const description = String(fd.get("description") ?? "").trim();
  const starts = ymd(fd.get("starts_on")), ends = ymd(fd.get("ends_on"));
  if (!name) return { error: "Give the challenge a name." };
  if (!starts || !ends) return { error: "Pick the first and last day." };
  if (ends < starts) return { error: "The last day is before the first day." };
  const pts = (k: string, d: number) => Math.min(100, Math.max(0, int(fd.get(k), d)));
  const row = {
    gym_id: ctx.gymId, name: name.slice(0, 80), description: description.slice(0, 1000), starts_on: starts, ends_on: ends,
    pts_checkin: pts("pts_checkin", 1), pts_score: pts("pts_score", 1), pts_pr: pts("pts_pr", 2),
    everyone: fd.get("everyone") === "on", show_tv: fd.get("show_tv") === "on", created_by: ctx.userId,
  };
  const id = String(fd.get("id") ?? "");
  const supabase = await supabaseServer();
  const { error } = id ? await supabase.from("challenges").update(row).eq("id", id) : await supabase.from("challenges").insert(row);
  if (error) return { error: error.message };
  refreshCh();
  return { ok: id ? "Challenge updated." : "Challenge created. Members can join it in the app." };
}

export async function setChallengeVisible(id: string, visible: boolean): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("challenges").update({ is_visible: visible }).eq("id", id);
  refreshCh();
  return error ? { error: error.message } : { ok: visible ? "Showing." : "Hidden." };
}

export async function deleteChallenge(id: string): Promise<R> {
  await requireContext(STAFF);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("challenges").delete().eq("id", id);
  refreshCh();
  return error ? { error: error.message } : { ok: "Deleted." };
}

export async function addBonus(challengeId: string, personId: string, points: number, reason: string): Promise<R> {
  const ctx = await requireContext(STAFF);
  const p = Math.round(points);
  if (!p || Math.abs(p) > 100) return { error: "Points must be between -100 and 100." };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("challenge_bonus").insert({ challenge_id: challengeId, person_id: personId, gym_id: ctx.gymId, points: p, reason: reason.trim().slice(0, 120), created_by: ctx.userId });
  refreshCh();
  return error ? { error: error.message } : { ok: `${p > 0 ? "+" : ""}${p} points added.` };
}

/** Member: join or leave a challenge (for themselves or a child in their family). */
export async function joinChallenge(challengeId: string, personId: string, join: boolean): Promise<R> {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  if (join) {
    const { error } = await supabase.from("challenge_members").insert({ challenge_id: challengeId, person_id: personId, gym_id: ctx.gymId });
    if (error && !/duplicate/i.test(error.message)) return { error: "Couldn't join. The challenge may have ended." };
  } else {
    const { error } = await supabase.from("challenge_members").delete().eq("challenge_id", challengeId).eq("person_id", personId);
    if (error) return { error: error.message };
  }
  refreshCh();
  return { ok: join ? "You're in!" : "You left the challenge." };
}

// ---------------------------------------------------------------------
// How are you feeling today
// ---------------------------------------------------------------------
export async function saveWellness(personId: string, onDate: string, v: { energy: number | null; sleep: number | null; soreness: number | null; note: string; pain?: string[] }): Promise<R> {
  const ctx = await requireContext();
  const ok = (n: number | null) => n == null || (Number.isInteger(n) && n >= 1 && n <= 5);
  if (!ok(v.energy) || !ok(v.sleep) || !ok(v.soreness)) return { error: "Pick 1 to 5." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(onDate)) return { error: "Bad date." };
  const pain = [...new Set((v.pain ?? []).filter((k) => PAIN_AREAS.some((a) => a[0] === k)))];
  const note = v.note.trim().slice(0, 280) || null;
  if (v.energy == null && v.sleep == null && v.soreness == null && !pain.length && !note) return { error: "Tap at least one thing." };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("wellness_checkins").upsert({
    gym_id: ctx.gymId, person_id: personId, on_date: onDate, energy: v.energy, sleep: v.sleep, soreness: v.soreness, note, pain,
  }, { onConflict: "person_id,on_date" });
  if (error) return { error: "Couldn't save your check-in." };
  revalidatePath("/app/stats"); revalidatePath("/app"); revalidatePath("/app/schedule");
  return { ok: "Thanks! Your coach can see this before class." };
}
