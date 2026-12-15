import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/context";
import { supabaseServer, supabaseAdmin } from "@/lib/supabase/server";
import { ThemeStyle, Logo } from "@/components/theme";
import { PayStatus } from "@/components/billing-bits";
import { fmtDate, money } from "@/lib/utils";
import { invoiceNo, METHOD_LABEL } from "@/lib/invoices";
import { PrintButton } from "@/app/r/[token]/print-button";
import { ChevronLeft } from "lucide-react";

export const metadata = { title: "Invoice", robots: { index: false } };

const DESK = ["owner", "manager", "front_desk"];

/** One printable invoice for any payment (card, cash, check...). Who can open it = who can read the payment (the member, their household adult, or the front desk). */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { data: p } = await supabase.from("payments").select("*").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!p) notFound();
  const admin = supabaseAdmin();
  const [{ data: person }, { data: inv }, { data: refunds }, { data: forM }] = await Promise.all([
    p.person_id ? admin.from("people").select("id, first_name, last_name, email").eq("id", p.person_id).eq("gym_id", ctx.gymId).maybeSingle() : Promise.resolve({ data: null }),
    p.stripe_invoice_id ? admin.from("invoices").select("number, period_start, period_end, hosted_url, pdf_url").eq("stripe_invoice_id", p.stripe_invoice_id).eq("gym_id", ctx.gymId).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("refunds").select("amount_cents, reason, created_at").eq("payment_id", p.id).order("created_at"),
    p.membership_id ? admin.from("memberships").select("person_id, people!memberships_person_id_fkey(first_name, last_name)").eq("id", p.membership_id).eq("gym_id", ctx.gymId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const forWho = forM && forM.person_id !== p.person_id ? (forM.people as unknown as { first_name: string; last_name: string } | null) : null;
  const brand = ctx.settings.brand ?? {};
  const c = ctx.settings.contact ?? {};
  const tz = c.timezone || "America/Los_Angeles";
  const staff = DESK.includes(ctx.role) && p.person_id !== ctx.personId;
  const back = staff && p.person_id ? `/admin/people/${p.person_id}?tab=billing` : "/app/invoices";
  const paid = ["succeeded", "partially_refunded", "refunded"].includes(p.status);
  const refunded = p.refunded_cents ?? 0;
  const addr = [c.address, [c.city, c.state].filter(Boolean).join(", ") + (c.postal_code ? ` ${c.postal_code}` : "")].filter((s) => s && s.trim());

  return (
    <div className="min-h-dvh bg-bg print:bg-white">
      <ThemeStyle accent={brand.accent_color ?? null} />
      <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-3 print:hidden">
          <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted flex-1"><ChevronLeft size={16} />{staff ? "Back to billing" : "Invoices"}</Link>
          <PrintButton />
        </div>
        <article className="rounded-2xl border border-line bg-surface p-5 sm:p-8 space-y-6 print:border-0 print:p-0" data-testid="invoice">
          <header className="flex items-start gap-3">
            <Logo name={ctx.gymName} logo={brand.logo_url ?? null} size={44} />
            <div className="flex-1 min-w-0">
              <p className="font-semibold">{ctx.gymName}</p>
              {addr.map((l) => <p key={l} className="text-sm text-muted">{l}</p>)}
              {c.email && <p className="text-sm text-muted">{c.email}</p>}
              {c.phone && <p className="text-sm text-muted">{c.phone}</p>}
            </div>
            <div className="text-right">
              <p className="text-xl font-semibold">{paid ? "Receipt" : "Invoice"}</p>
              <p className="text-sm text-muted" data-testid="invoice-number">#{invoiceNo(p, inv?.number)}</p>
            </div>
          </header>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted">Billed to</p>
              <p className="font-medium">{person ? `${person.first_name} ${person.last_name}`.trim() : "Walk-in"}</p>
              {person?.email && <p className="text-muted break-all">{person.email}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-muted">Date</p>
              <p className="font-medium">{fmtDate(p.created_at, tz)}</p>
              <div className="mt-1"><PayStatus status={p.status} /></div>
            </div>
          </div>

          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="py-2 font-medium">Description</th><th className="py-2 font-medium text-right">Amount</th></tr></thead>
            <tbody>
              <tr className="border-b border-line">
                <td className="py-3 pr-3">
                  <p className="font-medium">{p.description ?? "Payment"}</p>
                  {forWho && <p className="text-xs text-muted">For {`${forWho.first_name} ${forWho.last_name}`.trim()}</p>}
                  {inv?.period_start && inv.period_end && <p className="text-xs text-muted">Service period {fmtDate(inv.period_start, tz)} to {fmtDate(inv.period_end, tz)}</p>}
                </td>
                <td className="py-3 text-right tabular-nums">{money(p.amount_cents)}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr><td className="pt-3 text-right text-muted pr-3">Total</td><td className="pt-3 text-right font-semibold tabular-nums">{money(p.amount_cents)}</td></tr>
              {paid && <tr><td className="pt-1 text-right text-muted pr-3">Paid ({METHOD_LABEL[p.method] ?? p.method})</td><td className="pt-1 text-right tabular-nums">{money(p.amount_cents)}</td></tr>}
              {(refunds ?? []).map((r, i) => <tr key={i}><td className="pt-1 text-right text-muted pr-3">Refunded {fmtDate(r.created_at, tz)}</td><td className="pt-1 text-right tabular-nums">-{money(r.amount_cents)}</td></tr>)}
              {!(refunds ?? []).length && refunded > 0 && <tr><td className="pt-1 text-right text-muted pr-3">Refunded</td><td className="pt-1 text-right tabular-nums">-{money(refunded)}</td></tr>}
              {refunded > 0 && <tr><td className="pt-1 text-right text-muted pr-3">Net paid</td><td className="pt-1 text-right font-semibold tabular-nums">{money(p.amount_cents - refunded)}</td></tr>}
              {!paid && <tr><td className="pt-1 text-right text-muted pr-3">Amount due</td><td className="pt-1 text-right font-semibold tabular-nums">{money(p.amount_cents)}</td></tr>}
            </tfoot>
          </table>

          {p.status === "failed" && <p className="text-sm text-red-700">This payment didn&apos;t go through{p.failure_message ? `: ${p.failure_message}` : ""}.</p>}
          <p className="text-xs text-muted">Thank you for training with {ctx.gymName}.</p>
        </article>
        {(inv?.pdf_url || p.receipt_url) && (
          <p className="text-sm text-muted print:hidden">
            Card processor copy: {inv?.pdf_url ? <a href={inv.pdf_url} target="_blank" className="text-brand-strong font-medium">Stripe invoice PDF</a> : <a href={p.receipt_url!} target="_blank" className="text-brand-strong font-medium">Stripe receipt</a>}
          </p>
        )}
        <p className="text-xs text-muted print:hidden">Tip: tap &quot;Save as PDF&quot; and pick &quot;Save as PDF&quot; as the printer to keep a copy.</p>
      </div>
    </div>
  );
}
