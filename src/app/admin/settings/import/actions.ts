"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { type ImportKind, parseDate, parseDateTime, yes, mapStatus, membershipStatus, sourceCounts } from "@/lib/import-fields";
import { normPhone } from "@/lib/utils";
import { liftKey, repsOf, weightLb, divisionOf } from "@/lib/history-import";
import { gymLevels } from "@/lib/workouts";

type Row = Record<string, string>;
export type ImportSummary = { created: number; updated: number; skipped: number; problems: { row: number; issue: string }[]; jobId?: string; error?: string };

type P = { id: string; email: string | null; phone: string | null; kilo_id: string | null; first_name: string; last_name: string };

function splitName(r: Row) {
  let first = r.first_name?.trim() || "";
  let last = r.last_name?.trim() || "";
  if (!first && r.full_name) {
    const parts = r.full_name.trim().split(/\s+/);
    if (r.full_name.includes(",")) { const [l, f] = r.full_name.split(","); first = f.trim(); last = l.trim(); }
    else { first = parts[0]; last = parts.slice(1).join(" "); }
  }
  return { first, last };
}

export async function runImport(kind: ImportKind, fileName: string, mapping: Record<string, string>, rows: Row[]): Promise<ImportSummary> {
  const ctx = await requireContext(ADMIN);
  const supabase = await supabaseServer();
  const g = ctx.gymId;
  const lvls = gymLevels(ctx.settings.rules);
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const out: ImportSummary = { created: 0, updated: 0, skipped: 0, problems: [] };
  const startedAt = new Date().toISOString();   // marks everyone in a members file, for the go-live reconciliation

  // Load everyone once so we can match quickly and never create duplicates.
  const people: P[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("people").select("id, email, phone, kilo_id, first_name, last_name").eq("gym_id", g).is("archived_at", null).range(from, from + 999);
    people.push(...((data ?? []) as P[]));
    if (!data || data.length < 1000) break;
  }
  const byKilo = new Map(people.filter((p) => p.kilo_id).map((p) => [p.kilo_id!, p]));
  const byEmail = new Map(people.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p]));
  const byPhone = new Map(people.filter((p) => p.phone).map((p) => [normPhone(p.phone)!, p]));
  const byName = new Map(people.map((p) => [`${p.first_name} ${p.last_name}`.toLowerCase().trim(), p]));

  const find = (r: Row) => {
    const { first, last } = splitName(r);
    return (r.kilo_id && byKilo.get(r.kilo_id.trim())) || (r.email && byEmail.get(r.email.trim().toLowerCase())) || (r.phone && byPhone.get(normPhone(r.phone)!)) || (first && byName.get(`${first} ${last}`.toLowerCase().trim())) || null;
  };
  const remember = (p: P) => {
    if (p.kilo_id) byKilo.set(p.kilo_id, p);
    if (p.email) byEmail.set(p.email.toLowerCase(), p);
    if (p.phone) byPhone.set(normPhone(p.phone)!, p);
    byName.set(`${p.first_name} ${p.last_name}`.toLowerCase().trim(), p);
  };

  async function upsertPerson(r: Row, i: number, extra: Record<string, unknown> = {}, createIfMissing = true): Promise<P | null> {
    const { first, last } = splitName(r);
    const existing = find(r);
    const email = r.email?.trim().toLowerCase() || null;
    const fields: Record<string, unknown> = { ...extra };
    if (first) fields.first_name = first;
    if (last) fields.last_name = last;
    if (email && email.includes("@")) fields.email = email;
    if (r.phone) fields.phone = normPhone(r.phone);
    if (r.kilo_id) fields.kilo_id = r.kilo_id.trim();
    if (existing) {
      // only fill blanks / update provided values; never wipe data
      const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined && v !== ""));
      if (existing.kilo_id && patch.kilo_id && existing.kilo_id !== patch.kilo_id) delete patch.kilo_id;
      if (Object.keys(patch).length) {
        const { error } = await supabase.from("people").update(patch).eq("id", existing.id);
        if (error) { out.problems.push({ row: i, issue: error.message }); return existing; }
      }
      return existing;
    }
    if (!createIfMissing) { out.problems.push({ row: i, issue: "No matching person found" }); return null; }
    if (!first) { out.problems.push({ row: i, issue: "Missing name" }); return null; }
    const { data, error } = await supabase.from("people").insert({ gym_id: g, first_name: first, last_name: last, ...fields }).select("id, email, phone, kilo_id, first_name, last_name").single();
    if (error) { out.problems.push({ row: i, issue: error.message }); return null; }
    remember(data as P);
    return data as P;
  }

  if (kind === "members") {
    for (const [idx, r] of rows.entries()) {
      const i = idx + 2;
      const before = find(r);
      const extra: Record<string, unknown> = { kilo_seen_at: startedAt };
      const st = mapStatus(r.status);
      if (st) extra.status = st;
      else if (!before) extra.status = "active";
      if (r.birthday) extra.birthday = parseDate(r.birthday);
      if (r.joined_on) extra.joined_on = parseDate(r.joined_on);
      for (const k of ["address_line1", "city", "state", "postal_code", "gender", "emergency_name", "source"]) if (r[k]) extra[k] = r[k].trim();
      if (r.emergency_phone) extra.emergency_phone = normPhone(r.emergency_phone);
      if (r.tags) extra.tags = r.tags.split(/[;,|]/).map((t) => t.trim().toLowerCase()).filter(Boolean);
      if (r.email_opt_in !== undefined && r.email_opt_in !== "") Object.assign(extra, { email_opt_in: yes(r.email_opt_in), email_opt_in_at: new Date().toISOString(), email_opt_in_source: "kilo_import" });
      if (r.sms_opt_in !== undefined && r.sms_opt_in !== "") Object.assign(extra, { sms_opt_in: yes(r.sms_opt_in), sms_opt_in_at: new Date().toISOString(), sms_opt_in_source: "kilo_import" });
      const p = await upsertPerson(r, i, extra);
      if (!p) out.skipped++;
      else if (before) out.updated++;
      else out.created++;
    }
  }

  if (kind === "memberships") {
    const { data: plans } = await supabase.from("plans").select("id, name").eq("gym_id", g);
    const planByName = new Map((plans ?? []).map((p) => [p.name.toLowerCase(), p.id]));
    for (const [idx, r] of rows.entries()) {
      const i = idx + 2;
      const p = await upsertPerson(r, i, {}, true);
      if (!p) { out.skipped++; continue; }
      const planName = r.plan_name?.trim();
      if (!planName) { out.problems.push({ row: i, issue: "Missing plan name" }); out.skipped++; continue; }
      let planId = planByName.get(planName.toLowerCase());
      if (!planId) {
        const cents = r.price ? Math.round(Number(r.price.replace(/[^0-9.]/g, "")) * 100) || 0 : 0;
        const isPack = /pack|punch|class card|drop/i.test(planName);
        const { data: np, error } = await supabase.from("plans").insert({ gym_id: g, name: planName, kind: isPack ? "pack" : "recurring", price_cents: cents, interval: isPack ? "once" : "month", visible_online: false }).select("id").single();
        if (error) { out.problems.push({ row: i, issue: error.message }); out.skipped++; continue; }
        planId = np.id; planByName.set(planName.toLowerCase(), np.id);
      }
      const status = membershipStatus(r.status);
      const rec = {
        gym_id: g, person_id: p.id, plan_id: planId, status,
        start_date: parseDate(r.start_date), end_date: parseDate(r.end_date), next_bill_date: parseDate(r.next_bill_date),
        classes_remaining: r.classes_remaining ? Number(r.classes_remaining) || null : null,
        // each member's own price from Kilo (grandfathered rates stay when billing moves here)
        ...(r.price && Number(r.price.replace(/[^0-9.]/g, "")) > 0 ? { price_cents: Math.round(Number(r.price.replace(/[^0-9.]/g, "")) * 100) } : {}),
        kilo_id: r.membership_id?.trim() || null, source: "kilo",
      };
      let existingId: string | null = null;
      let billedHere = false;
      if (rec.kilo_id) {
        const { data } = await supabase.from("memberships").select("id, billing").eq("gym_id", g).eq("kilo_id", rec.kilo_id).maybeSingle();
        existingId = data?.id ?? null; billedHere = data?.billing === "stripe";
      } else {
        let q = supabase.from("memberships").select("id, billing").eq("person_id", p.id).eq("plan_id", planId);
        q = rec.start_date ? q.eq("start_date", rec.start_date) : q.is("start_date", null);
        const { data } = await q.maybeSingle();
        existingId = data?.id ?? null; billedHere = data?.billing === "stripe";
      }
      // Already moved to card billing here: this app is now the source of truth, so Kilo's copy is ignored.
      if (billedHere) { out.updated++; continue; }
      const { error } = existingId ? await supabase.from("memberships").update(rec).eq("id", existingId) : await supabase.from("memberships").insert(rec);
      if (error) { out.problems.push({ row: i, issue: error.message }); out.skipped++; continue; }
      if (existingId) out.updated++; else out.created++;
      // keep the person's status in line with their membership
      const personStatus = status === "active" ? "active" : status === "past_due" ? "past_due" : status === "frozen" ? "frozen" : null;
      if (personStatus) await supabase.from("people").update({ status: personStatus, joined_on: rec.start_date ?? undefined }).eq("id", p.id).in("status", ["lead", "trial", "former", "cancelled", "active", "frozen", "past_due"]);
    }
  }

  if (kind === "attendance") {
    const batch: Record<string, unknown>[] = [];
    for (const [idx, r] of rows.entries()) {
      const i = idx + 2;
      const p = find(r);
      if (!p) { out.problems.push({ row: i, issue: "No matching person (import members first)" }); out.skipped++; continue; }
      const at = parseDateTime(r.checked_in_at, r.time, tz);
      if (!at) { out.problems.push({ row: i, issue: `Can't read the date "${r.checked_in_at}"` }); out.skipped++; continue; }
      const key = r.attendance_id?.trim() ? `kilo:${r.attendance_id.trim()}` : `${p.id}|${at}|${(r.class_name ?? "").trim().toLowerCase()}`;
      batch.push({ gym_id: g, person_id: p.id, checked_in_at: at, method: "import", class_name: r.class_name?.trim() || null, dedupe_key: key });
    }
    for (let k = 0; k < batch.length; k += 500) {
      const chunk = batch.slice(k, k + 500);
      const { data, error } = await supabase.from("check_ins").upsert(chunk, { onConflict: "gym_id,dedupe_key", ignoreDuplicates: true }).select("id");
      if (error) { out.problems.push({ row: 0, issue: error.message }); continue; }
      out.created += data?.length ?? 0;
      out.skipped += chunk.length - (data?.length ?? 0);
    }
    await supabase.rpc("refresh_member_stats", { p_gym: g });
  }

  if (kind === "leads") {
    const stageMap = (s?: string) => {
      const v = (s ?? "").toLowerCase();
      if (/won|join|convert/.test(v)) return "won";
      if (/lost|dead|not interested/.test(v)) return "lost";
      if (/no.?show/.test(v)) return "no_show";
      if (/show|attended/.test(v)) return "intro_showed";
      if (/book|scheduled/.test(v)) return "intro_booked";
      if (/contact|called|texted/.test(v)) return "contacted";
      return "new";
    };
    for (const [idx, r] of rows.entries()) {
      const i = idx + 2;
      const before = find(r);
      const p = await upsertPerson(r, i, before ? {} : { status: "lead", source: r.source?.trim() || null });
      if (!p) { out.skipped++; continue; }
      const { data: lead } = await supabase.from("leads").select("id").eq("person_id", p.id).maybeSingle();
      const rec = { gym_id: g, person_id: p.id, source: r.source?.trim() || null, interest: r.interest?.trim() || null, stage: stageMap(r.stage), kilo_id: r.kilo_id?.trim() || null, ...(r.created_at && parseDate(r.created_at) ? { created_at: parseDate(r.created_at) } : {}) };
      const { error } = lead ? await supabase.from("leads").update(rec).eq("id", lead.id) : await supabase.from("leads").insert(rec);
      if (error) { out.problems.push({ row: i, issue: error.message }); out.skipped++; continue; }
      if (r.notes?.trim() && !lead) await supabase.from("activities").insert({ gym_id: g, person_id: p.id, kind: "note", body: r.notes.trim(), created_by: ctx.userId });
      if (lead || before) out.updated++; else out.created++;
    }
  }

  if (kind === "prs" || kind === "results") {
    // History from another app: only for people already here (never creates anyone), and safe to run twice.
    type Res = { gym_id: string; person_id: string; on_date: string; name: string; display: string; division: string | null; note: string | null; source: string };
    type Lift = { gym_id: string; person_id: string; lift: string; reps: number; weight_lb: number; on_date: string; note: string | null; source: string; is_pr: boolean };
    const results: Res[] = [], liftRows: (Lift & { row: number })[] = [];
    const today = new Date().toISOString().slice(0, 10);
    for (const [idx, r] of rows.entries()) {
      const i = idx + 2;
      const p = find(r);
      if (!p) { out.problems.push({ row: i, issue: "No matching member here (check the email or name)" }); out.skipped++; continue; }
      const on = parseDate(r.on_date) ?? (kind === "prs" ? today : null);
      if (!on) { out.problems.push({ row: i, issue: `Can't read the date "${r.on_date ?? ""}"` }); out.skipped++; continue; }
      const note = r.note?.trim().slice(0, 500) || null;
      if (kind === "prs") {
        const name = r.lift?.trim();
        if (!name) { out.problems.push({ row: i, issue: "Missing lift" }); out.skipped++; continue; }
        const reps = repsOf(r.reps, name);
        const lb = weightLb(r.weight, r.unit);
        if (lb !== null && reps >= 1 && reps <= 20 && lb < 2000) {
          liftRows.push({ row: i, gym_id: g, person_id: p.id, lift: liftKey(name), reps, weight_lb: lb, on_date: on, note, source: "import", is_pr: false });
        } else if (r.weight?.trim()) {
          // a time, reps or distance PR ("Fran 3:45", "1 mile 6:10"): keep it as a result instead
          const display = `${r.weight.trim()}${r.unit?.trim() && !r.weight.includes(r.unit.trim()) ? ` ${r.unit.trim()}` : ""}`;
          results.push({ gym_id: g, person_id: p.id, on_date: on, name: name.slice(0, 120), display: display.slice(0, 120), division: null, note, source: "import" });
        } else { out.problems.push({ row: i, issue: "Missing weight" }); out.skipped++; }
      } else {
        const name = r.workout?.trim(), score = r.score?.trim();
        if (!name || !score) { out.problems.push({ row: i, issue: !name ? "Missing workout name" : "Missing score" }); out.skipped++; continue; }
        results.push({ gym_id: g, person_id: p.id, on_date: on, name: name.slice(0, 120), display: score.slice(0, 120), division: divisionOf(r.division, lvls), note, source: "import" });
      }
    }

    if (liftRows.length) {
      // what's already here for these people, so a second run adds nothing and PR flags follow the real order
      const ids = [...new Set(liftRows.map((l) => l.person_id))];
      const have: { person_id: string; lift: string; reps: number; weight_lb: number; on_date: string; source: string | null }[] = [];
      for (let k = 0; k < ids.length; k += 200) {
        for (let from = 0; ; from += 1000) {
          const { data } = await supabase.from("lift_logs").select("person_id, lift, reps, weight_lb, on_date, source").in("person_id", ids.slice(k, k + 200)).range(from, from + 999);
          have.push(...(data ?? []));
          if (!data || data.length < 1000) break;
        }
      }
      const sig = (l: { person_id: string; lift: string; reps: number; weight_lb: number; on_date: string }) => `${l.person_id}|${l.lift}|${l.reps}|${Number(l.weight_lb)}|${l.on_date}`;
      const seen = new Set(have.filter((h) => h.source === "import").map(sig));
      const fresh: (Lift & { row: number })[] = [];
      for (const l of liftRows) { const k = sig(l); if (seen.has(k)) { out.updated++; continue; } seen.add(k); fresh.push(l); }
      // a PR = heavier than anything earlier for the same person, lift and reps
      const all = [...have.map((h) => ({ ...h, weight_lb: Number(h.weight_lb), mine: null as Lift | null })), ...fresh.map((f) => ({ ...f, mine: f as Lift }))]
        .sort((a, b) => a.on_date.localeCompare(b.on_date));
      const best = new Map<string, number>();
      for (const a of all) {
        const k = `${a.person_id}|${a.lift}|${a.reps}`;
        const prev = best.get(k);
        if (a.mine) a.mine.is_pr = prev !== undefined && a.weight_lb > prev;
        if (prev === undefined || a.weight_lb > prev) best.set(k, a.weight_lb);
      }
      for (let k = 0; k < fresh.length; k += 500) {
        const chunk = fresh.slice(k, k + 500);
        const { error } = await supabase.from("lift_logs").insert(chunk.map((l) => ({ gym_id: l.gym_id, person_id: l.person_id, lift: l.lift, reps: l.reps, weight_lb: l.weight_lb, on_date: l.on_date, note: l.note, source: l.source, is_pr: l.is_pr })));
        if (error) { out.problems.push({ row: chunk[0].row, issue: error.message }); out.skipped += chunk.length; continue; }
        out.created += chunk.length;
      }
    }

    if (results.length) {
      // last row wins when the file has the same person, day and workout twice
      const uniq = new Map(results.map((x) => [`${x.person_id}|${x.on_date}|${x.name.toLowerCase()}`, x]));
      const ids = [...new Set(results.map((x) => x.person_id))];
      const before = new Set<string>();
      for (let k = 0; k < ids.length; k += 200) {
        for (let from = 0; ; from += 1000) {
          const { data } = await supabase.from("imported_results").select("person_id, on_date, name").in("person_id", ids.slice(k, k + 200)).range(from, from + 999);
          (data ?? []).forEach((d) => before.add(`${d.person_id}|${d.on_date}|${d.name.toLowerCase()}`));
          if (!data || data.length < 1000) break;
        }
      }
      out.skipped += results.length - uniq.size;
      const list = [...uniq.entries()];
      for (let k = 0; k < list.length; k += 500) {
        const chunk = list.slice(k, k + 500);
        const { error } = await supabase.from("imported_results").upsert(chunk.map(([, v]) => v), { onConflict: "person_id,on_date,name" });
        if (error) { out.problems.push({ row: 0, issue: error.message }); out.skipped += chunk.length; continue; }
        for (const [key] of chunk) { if (before.has(key)) out.updated++; else out.created++; }
      }
    }
  }

  const { data: job } = await supabase.from("import_jobs").insert({
    gym_id: g, kind, file_name: fileName, row_count: rows.length, created_count: out.created, updated_count: out.updated,
    skipped_count: out.skipped, problems: out.problems.slice(0, 500), mapping, created_by: ctx.userId,
    source_counts: { ...sourceCounts(kind, rows), started_at: startedAt },
  }).select("id").single();
  out.jobId = job?.id;
  revalidatePath("/admin", "layout");
  return out;
}
