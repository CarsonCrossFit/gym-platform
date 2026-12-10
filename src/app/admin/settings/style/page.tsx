import { requireContext } from "@/lib/context";
import {
  Card, CardHeader, Badge, StatusBadge, RiskDot, Stat, Empty, Notice, Field, Input, Select, Textarea, Toggle, Avatar, Skeleton, buttonClass, Tabs,
} from "@/components/ui";
import { StatCard } from "@/components/stat-card";
import { fmtDate, fmtDateTime, fmtTime, money, relDays } from "@/lib/utils";
import { readableOn } from "@/lib/utils";
import { Users, Plus, Trash2 } from "lucide-react";
import { Demos, PhoneDemos } from "./demos";

export const metadata = { title: "Style guide" };

const GRAYS = [
  ["Page", "--bg"], ["Subtle", "--subtle"], ["Border", "--line"], ["Strong border", "--line-strong"], ["Muted text", "--muted"], ["Text", "--ink"],
];
const STATUS = ["active", "trial", "frozen", "past_due", "cancelled", "lead"];
const SIZES: [string, string, string][] = [
  ["text-xs", "13px", "Small notes and labels only"], ["text-sm", "14px", "Tables, secondary text, buttons"], ["text-base", "16px", "Body text and every input"],
  ["text-lg", "20px", "Section titles"], ["text-2xl", "24px", "Page titles"], ["text-3xl", "32px", "Big numbers"], ["text-4xl", "40px", "The biggest numbers (dashboard, kiosk)"],
];

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={note} />
      <div className="px-5 pb-5">{children}</div>
    </Card>
  );
}

/** Owner-only: every color, text size and component in one place. New screens use only these. */
export default async function StyleGuide() {
  const ctx = await requireContext(["owner"]);
  const accent = ctx.settings.brand.accent_color || "#E4572E";
  const now = new Date();
  return (
    <div className="space-y-5" data-testid="style-guide">
      <Notice tone="blue" title="This is the design system">
        Every screen uses these colors, sizes and components. Change the brand color in Gym &amp; branding and the whole app follows. The full rules are in DESIGN.md in the code.
      </Notice>

      <Section title="Colors" note="White page, near-black text, one gray scale, and your one brand color. Status colors only ever mean status.">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {GRAYS.map(([n, v]) => (
            <div key={v}>
              <div className="h-14 rounded-lg border border-line" style={{ background: `var(${v})` }} />
              <p className="mt-1.5 text-sm font-medium">{n}</p>
              <p className="text-xs text-muted font-mono">{v}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <div className="h-14 rounded-lg grid place-items-center text-sm font-medium" style={{ background: accent, color: readableOn(accent) }}>Aa</div>
            <p className="mt-1.5 text-sm font-medium">Brand</p>
            <p className="text-xs text-muted font-mono">{accent}</p>
          </div>
          <div><div className="h-14 rounded-lg bg-brand-soft grid place-items-center text-sm font-medium text-brand-strong">Aa</div><p className="mt-1.5 text-sm font-medium">Brand, soft</p><p className="text-xs text-muted">Active menu item</p></div>
          <div><div className="h-14 rounded-lg bg-emerald-50 border border-emerald-200" /><p className="mt-1.5 text-sm font-medium">Success</p><p className="text-xs text-muted">Green</p></div>
          <div><div className="h-14 rounded-lg bg-amber-50 border border-amber-200" /><p className="mt-1.5 text-sm font-medium">Warning</p><p className="text-xs text-muted">Amber</p></div>
          <div><div className="h-14 rounded-lg bg-red-50 border border-red-200" /><p className="mt-1.5 text-sm font-medium">Danger</p><p className="text-xs text-muted">Red</p></div>
          <div><div className="h-14 rounded-lg bg-sky-50 border border-sky-200" /><p className="mt-1.5 text-sm font-medium">Info</p><p className="text-xs text-muted">Blue</p></div>
        </div>
      </Section>

      <Section title="Text" note="One font (Inter). Weights 400, 500 and 600 only. Sentence case, never ALL CAPS. Numbers line up (tabular).">
        <div className="divide-y divide-line">
          {SIZES.map(([cls, px, use]) => (
            <div key={cls} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-2.5">
              <span className="w-14 shrink-0 text-xs text-muted tabular-nums">{px}</span>
              <span className={`${cls} font-medium`}>{cls === "text-3xl" || cls === "text-4xl" ? "$1,234.00" : "Book a class"}</span>
              <span className="text-sm text-muted">{use}</span>
            </div>
          ))}
          <div className="flex flex-wrap gap-6 py-2.5 text-base"><span className="font-normal">Regular 400</span><span className="font-medium">Medium 500</span><span className="font-semibold">Semibold 600</span></div>
        </div>
      </Section>

      <Section title="Spacing, corners and borders" note="Spacing on a 4px grid. 8px corners on buttons and inputs, 12px on cards. 1px light borders. Shadows only on things that float.">
        <div className="flex flex-wrap items-end gap-3">
          {[4, 8, 12, 16, 24, 32, 48].map((n) => <div key={n} className="text-center"><div className="bg-brand-soft border border-line" style={{ width: n, height: n }} /><p className="text-xs text-muted mt-1">{n}</p></div>)}
          <div className="ml-6 h-12 w-28 rounded-lg border border-line-strong grid place-items-center text-xs text-muted">8px corner</div>
          <div className="h-12 w-28 rounded-xl border border-line grid place-items-center text-xs text-muted">12px corner</div>
          <div className="h-12 w-28 rounded-lg border border-line bg-surface shadow-[var(--shadow-float)] grid place-items-center text-xs text-muted">Floating</div>
        </div>
      </Section>

      <Section title="Buttons" note="One primary button per screen. Labels say exactly what happens. 44px tall on phones.">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("primary")}><Plus size={16} />Book class</button>
          <button type="button" className={buttonClass("secondary")}>Save changes</button>
          <button type="button" className={buttonClass("ghost")}>Skip</button>
          <button type="button" className={buttonClass("danger")}><Trash2 size={16} />Delete segment</button>
          <button type="button" className={buttonClass("primary")} disabled title="Waiver needed">Charge $159.00</button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("secondary", "sm")}>Small</button>
          <button type="button" className={buttonClass("secondary", "md")}>Medium</button>
          <button type="button" className={buttonClass("secondary", "lg")}>Large</button>
        </div>
      </Section>

      <Section title="Forms" note="One column, label above, help under it, errors in red saying how to fix them. Inputs are 16px so phones don't zoom.">
        <form className="max-w-md space-y-4" action="#">
          <Field label="Email" hint="We send receipts here."><Input type="email" inputMode="email" placeholder="maria@example.com" /></Field>
          <Field label="Phone" error="Add the area code, like (310) 555-0123."><Input type="tel" inputMode="tel" defaultValue="555-0123" aria-invalid /></Field>
          <Field label="Plan"><Select defaultValue="u"><option value="u">Unlimited</option><option value="3">3x per week</option></Select></Field>
          <Field label="Notes (optional)"><Textarea placeholder="Anything the coaches should know" /></Field>
          <Toggle name="demo" label="Text reminders" hint="A text 2 hours before class" defaultChecked />
        </form>
      </Section>

      <Section title="Status badges" note="Each status has one color everywhere. Risk always shows a word, never color alone.">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS.map((s) => <StatusBadge key={s} status={s} />)}
          <span className="mx-2 h-5 w-px bg-line" />
          <RiskDot risk="green" /><RiskDot risk="yellow" /><RiskDot risk="red" />
          <span className="mx-2 h-5 w-px bg-line" />
          <Badge>Tag</Badge><Badge tone="brand">New</Badge>
        </div>
      </Section>

      <Section title="Numbers and tiles" note="The number, the change against last period, and a small trend line. The whole tile opens the list behind it.">
        <div className="grid sm:grid-cols-3 gap-3">
          <Stat label="Paying members" value="139" hint="+4 vs last month" tone="up" />
          <StatCard label="Visits, last 30 days" value="1,204" href="/admin/reports/attendance" cta="Attendance report"
            spark={[3, 5, 4, 6, 7, 6, 8].map((v, i) => ({ label: `Week ${i + 1}`, value: v, display: `${v * 40} visits` }))} />
          <Card className="p-4"><p className="text-sm text-muted">Loading</p><Skeleton className="mt-2 h-8 w-24" /><Skeleton className="mt-2 h-3 w-32" /></Card>
        </div>
      </Section>

      <Section title="Tables" note="Light header, numbers on the right, the whole row opens the record. On phones a table turns into simple stacked cards.">
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="hidden sm:table w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted"><tr><th className="px-4 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Last visit</th><th className="px-4 py-2.5 font-medium text-right">Paid</th></tr></thead>
            <tbody className="divide-y divide-line">
              {[["Maria Lopez", "active", 2, 15900], ["Dev Rivers", "trial", 6, 0], ["Ivy Frost", "past_due", 12, 15900]].map(([n, s, d, c]) => (
                <tr key={n as string} className="hover:bg-subtle cursor-pointer"><td className="px-4 py-3 font-medium"><span className="flex items-center gap-3"><Avatar name={n as string} size={30} />{n}</span></td><td className="px-3 py-3"><StatusBadge status={s as string} /></td><td className="px-3 py-3 text-muted">{relDays(new Date(now.getTime() - (d as number) * 86400000))}</td><td className="px-4 py-3 text-right tabular-nums">{money(c as number)}</td></tr>
              ))}
            </tbody>
          </table>
          <ul className="sm:hidden divide-y divide-line">
            {[["Maria Lopez", "active", "2 days ago"], ["Dev Rivers", "trial", "6 days ago"]].map(([n, s, d]) => (
              <li key={n} className="flex items-center gap-3 p-4"><Avatar name={n} size={36} /><div className="flex-1"><p className="font-medium">{n}</p><p className="text-sm text-muted">Last visit {d}</p></div><StatusBadge status={s} /></li>
            ))}
          </ul>
        </div>
      </Section>

      <Section title="Tabs, notices and empty states">
        <Tabs base="/admin/settings/style" active="one" tabs={[{ key: "one", label: "Overview" }, { key: "two", label: "Billing", count: 3 }, { key: "three", label: "Notes" }]} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Notice tone="yellow" title="Card expires this month">Send an update-card link.</Notice>
          <Notice tone="red" title="Payment failed">Ivy Frost&apos;s $159.00 didn&apos;t go through.</Notice>
          <Notice tone="green" title="All caught up">No failed payments.</Notice>
          <Notice tone="blue" title="Tip">Press / anywhere to search.</Notice>
        </div>
        <Card className="mt-4"><Empty icon={<Users size={22} />} title="No leads yet" body="Add your first lead." action={<span className={buttonClass("primary")}><Plus size={16} />Add lead</span>} /></Card>
      </Section>

      <Section title="Asking, telling and menus" note="Ask only before money and deletes, saying exactly what will happen. A short message confirms saves (with Undo where possible). Phones get bottom sheets.">
        <Demos />
      </Section>

      <Section title="Phones" note="The main action sits at the bottom where a thumb reaches it. Buttons show pressed, working, done and disabled (and say why). Undo instead of “Are you sure?” for things that can be put back. Long lists show the first few with Show more; long sections fold to one row.">
        <PhoneDemos />
      </Section>

      <Section title="Formats" note="The same everywhere.">
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted">Date</dt><dd>{fmtDate(now)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Date, another year</dt><dd>{fmtDate("2027-01-04")}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Time</dt><dd>{fmtTime(new Date("2026-12-07T02:00:00Z"))}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Date and time</dt><dd>{fmtDateTime(now)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Money</dt><dd className="tabular-nums">{money(123400)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">Relative</dt><dd>{relDays(new Date(now.getTime() - 2 * 86400000))}</dd></div>
        </dl>
      </Section>
    </div>
  );
}
