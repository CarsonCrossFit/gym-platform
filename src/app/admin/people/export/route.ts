import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { queryPeople, currentPlan } from "@/lib/people-query";
import { toCSV } from "@/lib/utils";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx || !["owner", "manager"].includes(ctx.role)) return new NextResponse("Only the owner or a manager can export.", { status: 403 });
  const f = Object.fromEntries(new URL(req.url).searchParams);
  const supabase = await supabaseServer();
  const { data } = await queryPeople(supabase, ctx.gymId, f, { all: true });
  const rows = (data ?? []).map((p) => ({
    first_name: p.first_name, last_name: p.last_name, email: p.email, phone: p.phone, status: p.status, risk: p.risk,
    plan: currentPlan(p.memberships), last_visit: p.last_visit_at?.slice(0, 10), joined_on: p.joined_on, birthday: p.birthday,
    tags: p.tags, kilo_id: p.kilo_id, id: p.id,
  }));
  const csv = toCSV(rows, ["first_name", "last_name", "email", "phone", "status", "risk", "plan", "last_visit", "joined_on", "birthday", "tags", "kilo_id", "id"]);
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="people-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
