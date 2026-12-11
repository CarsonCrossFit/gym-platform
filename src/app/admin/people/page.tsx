import Link from "next/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { queryPeople, currentPlan, PAGE_SIZE, type PeopleFilters } from "@/lib/people-query";
import { Card, PageHeader, ButtonLink, Badge, statusTone, RiskDot, Avatar, Empty } from "@/components/ui";
import { STATUS_LABEL, type PersonStatus } from "@/lib/types";
import { relDays, ageFrom } from "@/lib/utils";
import { PeopleFiltersBar } from "./filters";
import { Download, Upload, UserPlus, Users, Baby } from "lucide-react";

export const metadata = { title: "People" };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<PeopleFilters> }) {
  const ctx = await requireContext(DESK);
  const f = await searchParams;
  const supabase = await supabaseServer();
  const [{ data: people, count }, { data: plans }, { data: tagRows }] = await Promise.all([
    queryPeople(supabase, ctx.gymId, f),
    supabase.from("plans").select("id, name").eq("gym_id", ctx.gymId).order("name"),
    supabase.from("people").select("tags").eq("gym_id", ctx.gymId).neq("tags", "{}").limit(1000),
  ]);
  const tags = [...new Set((tagRows ?? []).flatMap((r) => r.tags as string[]))].sort();
  const page = Math.max(1, Number(f.page || 1));
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const isAdmin = ctx.role === "owner" || ctx.role === "manager";
  const qs = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && k !== "page") as [string, string][]);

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
          <>
            {/* desktop table */}
            <table className="hidden md:table w-full text-sm">
              <thead className="text-left text-xs text-muted bg-bg/60">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Plan</th>
                  <th className="px-3 py-3 font-medium">Last visit</th>
                  <th className="px-3 py-3 font-medium">Contact</th>
                  <th className="px-3 py-3 font-medium">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {people.map((p) => {
                  const age = ageFrom(p.birthday);
                  return (
                    <tr key={p.id} className="hover:bg-bg/60 group">
                      <td className="px-5 py-3">
                        <Link href={`/admin/people/${p.id}`} className="flex items-center gap-3">
                          <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={34} />
                          <span className="min-w-0">
                            <span className="font-medium group-hover:text-brand-strong flex items-center gap-2">
                              {p.preferred_name || p.first_name} {p.last_name}
                              {p.household_role === "child" && <Baby size={14} className="text-muted" aria-label="Child" />}
                            </span>
                            {age !== null && age < 18 && <span className="text-xs text-muted">Age {age}</span>}
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-2">
                          {["active", "past_due", "trial"].includes(p.status) && <RiskDot risk={p.risk} />}
                          <Badge tone={statusTone[p.status]}>{STATUS_LABEL[p.status as PersonStatus]}</Badge>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-muted">{currentPlan(p.memberships) ?? "—"}</td>
                      <td className="px-3 py-3 text-muted">{relDays(p.last_visit_at)}</td>
                      <td className="px-3 py-3 text-muted"><span className="block truncate max-w-56">{p.email ?? p.phone ?? "—"}</span></td>
                      <td className="px-3 py-3"><span className="flex flex-wrap gap-1">{(p.tags as string[]).slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {/* phone list */}
            <ul className="md:hidden divide-y divide-line">
              {people.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/people/${p.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
                    <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{p.preferred_name || p.first_name} {p.last_name}</p>
                      <p className="text-xs text-muted truncate">{currentPlan(p.memberships) ?? "No plan"} · {relDays(p.last_visit_at)}</p>
                    </div>
                    <span className="flex items-center gap-2">
                      {["active", "past_due", "trial"].includes(p.status) && <RiskDot risk={p.risk} />}
                      <Badge tone={statusTone[p.status]}>{STATUS_LABEL[p.status as PersonStatus]}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {pages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <p className="text-muted">Page {page} of {pages}</p>
          <div className="flex gap-2">
            {page > 1 && <ButtonLink variant="outline" size="sm" href={`/admin/people?${qs}&page=${page - 1}`}>Previous</ButtonLink>}
            {page < pages && <ButtonLink variant="outline" size="sm" href={`/admin/people?${qs}&page=${page + 1}`}>Next</ButtonLink>}
          </div>
        </div>
      )}
    </>
  );
}
