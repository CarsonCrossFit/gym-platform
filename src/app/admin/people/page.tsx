import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { queryPeople, toRow, PAGE_SIZE, type PeopleFilters } from "@/lib/people-query";
import { Card, PageHeader, ButtonLink, Empty } from "@/components/ui";
import { relDays, ageFrom } from "@/lib/utils";
import { PeopleFiltersBar } from "./filters";
import { PeopleList } from "./people-list";
import { Download, Upload, UserPlus, Users } from "lucide-react";

export const metadata = { title: "People" };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<PeopleFilters> }) {
  const ctx = await requireContext(DESK);
  const f = await searchParams;
  const supabase = await supabaseServer();
  // the list loads more as you scroll; ?n= says how many were on screen (so Back lands in the same place)
  const shown = Math.min(1000, Math.max(PAGE_SIZE, Math.ceil((Number(f.n) || 0) / PAGE_SIZE) * PAGE_SIZE));
  const [{ data: people, count }, { data: plans }, { data: tagRows }] = await Promise.all([
    queryPeople(supabase, ctx.gymId, f, { from: 0, to: shown - 1 }),
    supabase.from("plans").select("id, name").eq("gym_id", ctx.gymId).order("name"),
    supabase.from("people").select("tags").eq("gym_id", ctx.gymId).neq("tags", "{}").limit(1000),
  ]);
  const tags = [...new Set((tagRows ?? []).flatMap((r) => r.tags as string[]))].sort();
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  const filters = Object.fromEntries(Object.entries(f).filter(([k, v]) => v && k !== "page" && k !== "n")) as PeopleFilters;
  const qs = new URLSearchParams(filters as Record<string, string>);

  return (
    <>
      <PageHeader
        title="People"
        subtitle={`${count ?? 0} ${f.status === "lead" ? (count === 1 ? "lead" : "leads") : count === 1 ? "person" : "people"}${f.joined === "month" ? " joined this month" : ""}${f.archived === "1" ? " (archived)" : ""}`}
        actions={
          <>
            {isAdmin && <ButtonLink href={`/admin/people/export?${qs}`} variant="outline" prefetch={false}><Download size={16} />Export CSV</ButtonLink>}
            {isAdmin && <ButtonLink href="/admin/settings/import" variant="outline"><Upload size={16} />Import</ButtonLink>}
            <ButtonLink href="/admin/people/new"><UserPlus size={16} />Add person</ButtonLink>
          </>
        }
      />
      <PeopleFiltersBar plans={plans ?? []} tags={tags} />
      <Card className="mt-4 overflow-hidden">
        {!people?.length ? (
          <Empty icon={<Users size={22} />} title="No one matches these filters" body="Try clearing a filter, or add someone new." action={<ButtonLink href="/admin/people" variant="outline">Clear filters</ButtonLink>} />
        ) : (
          <PeopleList key={qs.toString()} initial={people.map((p) => toRow(p, { relDays, ageFrom }))} total={count ?? 0} filters={filters} />
        )}
      </Card>
    </>
  );
}
