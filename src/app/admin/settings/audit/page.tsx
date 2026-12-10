import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Card, Badge } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/utils";
import { ShowMore } from "@/components/show-more";
export const metadata = { title: "Audit log" };

const SKIP = new Set(["updated_at", "created_at", "id", "gym_id", "signature_png"]);

function diff(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const out: { k: string; b: unknown; a: unknown }[] = [];
  keys.forEach((k) => {
    if (SKIP.has(k) || k === "id" || k.endsWith("_id") || k.endsWith("_token")) return; // ids mean nothing to people
    const b = before?.[k], a = after?.[k];
    if (JSON.stringify(b) !== JSON.stringify(a)) out.push({ k, b, a });
  });
  return out;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A changed value in plain words: dates as "Thu, Dec 10", yes/no for true/false, no raw ids or code. */
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.map((x) => show(x)).join(", ").slice(0, 80) : "—";
  if (typeof v === "object") return "(details changed)";
  const t = String(v);
  if (UUID.test(t)) return "(linked record)";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return fmtDate(t);
  if (/^\d{4}-\d{2}-\d{2}T/.test(t)) return fmtDateTime(t);
  return t.replaceAll("_", " ").slice(0, 80);
};
const ACTION: Record<string, string> = { insert: "Added", update: "Changed", delete: "Deleted", wipe: "Wiped" };
const words = (t: string) => { const x = t.replaceAll("_", " "); return x.charAt(0).toUpperCase() + x.slice(1); };

export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string; table?: string }> }) {
  const ctx = await requireContext(["owner"]);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page || 1));
  const supabase = await supabaseServer();
  let q = supabase.from("audit_log").select("*").eq("gym_id", ctx.gymId).order("at", { ascending: false }).range((page - 1) * 50, page * 50 - 1);
  if (sp.table) q = q.eq("table_name", sp.table);
  const { data: rows } = await q;
  const actorIds = [...new Set((rows ?? []).map((r) => r.actor).filter(Boolean))];
  const { data: actors } = actorIds.length ? await supabase.from("gym_users").select("user_id, email").in("user_id", actorIds) : { data: [] };
  const who = new Map((actors ?? []).map((a) => [a.user_id, a.email]));
  return (
    <Card>
      <div className="px-5 py-4 border-b border-line">
        <h2 className="font-semibold">Change history</h2>
        <p className="text-sm text-muted">Every change to people, families, memberships, plans, waivers, staff access and settings. Owner only.</p>
      </div>
      <ShowMore className="divide-y divide-line" first={10} step={20} noun="changes">
        {(rows ?? []).map((r) => {
          const changes = r.action === "update" ? diff(r.before, r.after) : [];
          const label = (r.after?.first_name ?? r.before?.first_name) ? `${r.after?.first_name ?? r.before?.first_name} ${r.after?.last_name ?? r.before?.last_name ?? ""}` : r.after?.name ?? r.after?.title ?? r.after?.email ?? "";
          return (
            <li key={r.id} className="px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={r.action === "delete" || r.action === "wipe" ? "red" : r.action === "insert" ? "green" : "blue"}>{ACTION[r.action] ?? words(r.action)}</Badge>
                <span className="font-medium">{words(r.table_name)}</span>
                <span>{label}</span>
                <span className="ml-auto text-xs text-muted">{who.get(r.actor) ?? (r.actor ? "staff" : "system")} · {fmtDateTime(r.at)}</span>
              </div>
              {changes.length > 0 && (
                <ul className="mt-1.5 text-xs text-muted space-y-0.5">
                  {changes.slice(0, 6).map((c) => <li key={c.k}><span className="font-medium text-ink">{words(c.k)}</span>: {show(c.b)} → {show(c.a)}</li>)}
                </ul>
              )}
            </li>
          );
        })}
        {!rows?.length && <li className="px-5 py-8 text-sm text-muted text-center">No changes logged yet.</li>}
      </ShowMore>
      <div className="flex justify-end gap-2 p-4 text-sm">
        {page > 1 && <a className="underline" href={`?page=${page - 1}`}>Newer</a>}
        {(rows?.length ?? 0) === 50 && <a className="underline" href={`?page=${page + 1}`}>Older</a>}
      </div>
    </Card>
  );
}
