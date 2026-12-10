import { getContext } from "@/lib/context";
import { buildGymExport } from "@/lib/gym-data";
import { supabaseAdmin } from "@/lib/supabase/server";

// Owner only: the whole gym's data as spreadsheets in one .zip. Works while the account is paused or cancelled.
export async function GET() {
  const ctx = await getContext();
  if (!ctx) return new Response("Sign in first.", { status: 401 });
  if (ctx.role !== "owner" || ctx.support) return new Response("Only the gym's owner can download all its data.", { status: 403 });
  const { zip, counts } = await buildGymExport(ctx.gymId, ctx.gymName);
  await supabaseAdmin().from("platform_audit").insert({ actor: ctx.userId, actor_email: ctx.email, gym_id: ctx.gymId, action: "data_exported", detail: { files: counts.length, rows: counts.reduce((n, c) => n + c.rows, 0) } });
  const day = new Date().toISOString().slice(0, 10);
  const file = `${ctx.gymSlug}-data-${day}.zip`;
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "no-store",
    },
  });
}
