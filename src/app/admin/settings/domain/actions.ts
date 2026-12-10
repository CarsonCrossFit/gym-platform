"use server";
import { revalidatePath } from "next/cache";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseAdmin } from "@/lib/supabase/server";
import { has } from "@/lib/plan";
import { cleanDomain, hostingConnected, refreshDomain, removeFromHosting, recordsFor, addToHosting } from "@/lib/domains";

type R = { error?: string; ok?: string };
const done = () => revalidatePath("/admin/settings/domain");

export async function addDomain(input: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  if (!has(ctx.account, "custom_domain")) return { error: "Your own web address isn't part of your plan." };
  const c = cleanDomain(input);
  if (c.error) return { error: c.error };
  const admin = supabaseAdmin();
  const { data: taken } = await admin.from("gym_domains").select("gym_id").eq("domain", c.domain!).maybeSingle();
  if (taken) return { error: taken.gym_id === ctx.gymId ? "You've already added that one." : "Another gym is already using that address." };
  const { count } = await admin.from("gym_domains").select("id", { count: "exact", head: true }).eq("gym_id", ctx.gymId);
  if ((count ?? 0) >= 3) return { error: "You can connect up to 3 addresses. Remove one first." };
  // with the hosting connection, the hosting service has to accept it first (it refuses a domain another website uses)
  if (hostingConnected()) {
    const a = await addToHosting(c.domain!);
    if (!a.ok) return { error: a.error ?? "The hosting service didn't accept that domain. Try again in a minute." };
  }
  const { data: row, error } = await admin.from("gym_domains").insert({ gym_id: ctx.gymId, domain: c.domain!, records: recordsFor(c.domain!), created_by: ctx.userId, hosting_added: hostingConnected(),
    last_error: hostingConnected() ? null : "Waiting for the software team to connect it on their side (usually within a day)." }).select("id").single();
  if (error) return { error: error.message };
  await admin.from("audit_log").insert({ gym_id: ctx.gymId, actor: ctx.userId, table_name: "gym_domains", record_id: row.id, action: "domain_added", after: { domain: c.domain } });
  if (hostingConnected()) await refreshDomain(row.id);
  done();
  return { ok: "Added. Now add the records below at the company you bought the domain from." };
}

export async function checkDomain(id: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("gym_domains").select("id").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!row) return { error: "Not found." };
  const s = await refreshDomain(id);
  done();
  return s === "active" ? { ok: "Connected. Your address is live with a security certificate (https)." } : { ok: "Not connected yet. Check the records and try again later. Changes can take a few hours to spread." };
}

export async function removeDomain(id: string): Promise<R> {
  const ctx = await requireContext(ADMIN);
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("gym_domains").select("id, domain").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!row) return { error: "Not found." };
  await removeFromHosting(row.domain);
  await admin.from("gym_domains").delete().eq("id", id);
  await admin.from("audit_log").insert({ gym_id: ctx.gymId, actor: ctx.userId, table_name: "gym_domains", record_id: id, action: "domain_removed", before: { domain: row.domain } });
  done();
  return { ok: `Removed ${row.domain}.` };
}
