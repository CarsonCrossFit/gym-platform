import Link from "@/components/link";
import { requireContext } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { Card } from "@/components/ui";
import { PayStatus } from "@/components/billing-bits";
import { fmtDate, money } from "@/lib/utils";
import { invoiceNo, myBillingIds } from "@/lib/invoices";
import { ownPlans } from "@/lib/member";
import { ChevronLeft, ChevronRight, Receipt } from "lucide-react";

export const metadata = { title: "Invoices" };

export default async function MyInvoices({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const ids = await myBillingIds(ctx.personId);
  const supabase = await supabaseServer();
  const [{ data: pays }, { data: invs }, { data: people }, { data: next }] = await Promise.all([
    ids.length ? supabase.from("payments").select("id, person_id, membership_id, amount_cents, refunded_cents, status, description, created_at, stripe_invoice_id").eq("gym_id", ctx.gymId).in("person_id", ids).order("created_at", { ascending: false }).limit(500) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("invoices").select("stripe_invoice_id, number").eq("gym_id", ctx.gymId).in("person_id", ids) : Promise.resolve({ data: [] }),
    ids.length > 1 ? supabase.from("people").select("id, first_name, preferred_name").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("memberships").select("next_bill_date, price_cents, status, cancel_effective_date, plan_id").eq("person_id", ctx.personId!).in("status", ["active", "past_due"]).not("next_bill_date", "is", null).order("next_bill_date").limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // a household payer pays for the kids: say who each payment was for
  const mIds = [...new Set((pays ?? []).map((p) => p.membership_id).filter(Boolean))] as string[];
  // ids come from payments this person can already see; the kid's membership row may be hidden by RLS
  const { data: forRows } = mIds.length ? await supabaseAdmin().from("memberships").select("id, person_id, people!memberships_person_id_fkey(first_name, preferred_name)").in("id", mIds).eq("gym_id", ctx.gymId) : { data: [] };
  const forOf = new Map(((forRows ?? []) as unknown as { id: string; person_id: string; people: { first_name: string; preferred_name: string | null } | null }[]).map((r) => [r.id, { pid: r.person_id, name: r.people?.preferred_name || r.people?.first_name || "" }]));
  const num = new Map((invs ?? []).map((i) => [i.stripe_invoice_id, i.number]));
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.preferred_name || p.first_name]));
  const all = pays ?? [];
  const years = [...new Set(all.map((p) => p.created_at.slice(0, 4)))];
  const year = sp.y && years.includes(sp.y) ? sp.y : null;
  const list = year ? all.filter((p) => p.created_at.startsWith(year)) : all;
  const paidTotal = list.filter((p) => ["succeeded", "partially_refunded"].includes(p.status)).reduce((s, p) => s + p.amount_cents - p.refunded_cents, 0);
  const plan = next ? (await ownPlans(ctx.gymId, [next])).get(next.plan_id ?? "") : undefined;

  return (
    <div className="space-y-4">
      <Link href="/app/account" className="inline-flex items-center gap-1 text-sm text-muted -mb-2"><ChevronLeft size={16} />Me</Link>
      <h1 className="text-2xl font-bold tracking-tight">Invoices</h1>

      {next && !next.cancel_effective_date && plan?.interval && plan.interval !== "once" && (
        <Card className="p-4 flex items-center gap-3" data-testid="next-bill">
          <div className="flex-1"><p className="text-xs text-muted">Next bill</p><p className="font-medium">{fmtDate(next.next_bill_date)} · {plan.name}</p></div>
          <span className="font-semibold tabular-nums">{money(next.price_cents)}</span>
        </Card>
      )}

      {years.length > 1 && (
        <div className="flex gap-2 overflow-x-auto" data-testid="invoice-years">
          <Link href="/app/invoices" className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${!year ? "bg-ink text-white border-ink" : "border-line"}`}>All</Link>
          {years.map((y) => <Link key={y} href={`/app/invoices?y=${y}`} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${year === y ? "bg-ink text-white border-ink" : "border-line"}`}>{y}</Link>)}
        </div>
      )}

      <Card>
        {!list.length ? (
          <div className="p-6 text-center text-sm text-muted"><Receipt className="mx-auto mb-2" size={20} />No invoices yet.</div>
        ) : (
          <>
            <p className="px-4 pt-3 text-xs text-muted">{list.length} {list.length === 1 ? "invoice" : "invoices"} · {money(paidTotal)} paid{year ? ` in ${year}` : ""}</p>
            <ul className="divide-y divide-line" data-testid="invoice-list">
              {list.map((p) => (
                <li key={p.id}>
                  <Link href={`/invoice/${p.id}`} className="px-4 py-3 flex items-center gap-3 active:bg-bg" data-invoice={p.id}>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{p.description ?? "Payment"}</p>
                      <p className="text-xs text-muted">{fmtDate(p.created_at)} · #{invoiceNo(p, num.get(p.stripe_invoice_id ?? ""))}{(() => { const f = p.membership_id ? forOf.get(p.membership_id) : null; return f && f.pid !== p.person_id && f.name ? ` · for ${f.name}` : ids.length > 1 && nameOf.get(p.person_id!) ? ` · ${nameOf.get(p.person_id!)}` : ""; })()}</p>
                    </div>
                    <PayStatus status={p.status} />
                    <span className="font-semibold tabular-nums">{money(p.amount_cents)}</span>
                    <ChevronRight size={16} className="text-muted shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
