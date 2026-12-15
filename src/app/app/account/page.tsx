import Link from "@/components/link";
import { InstallHint } from "../install-hint";
import { TestInvite } from "./test-invite";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily, ownPlans } from "@/lib/member";
import { freezeStatus } from "@/lib/billing";
import { Card, Badge } from "@/components/ui";
import { ageFrom } from "@/lib/utils";
import { ProfileForm, SignOut, CommunityForm, BirthdayForm, PhotoPicker } from "./client";
import { PushToggle } from "@/components/push-toggle";
import { cookies } from "next/headers";
import { DisplaySettings } from "@/components/display-settings";
import { MEMBER_CHOICES, MEMBER_DEFAULT, MEMBER_MAX, THEME_COOKIE, pickTabs, themeOf } from "@/lib/app-tabs";
import { Palette, ChevronRight, QrCode, MessageCircle, BarChart3, Trophy, Gift, ShoppingBag, Receipt } from "lucide-react";

export default async function Account() {
  const ctx = await requireContext();
  const supabase = await supabaseServer();
  const { me, family } = await myFamily(ctx);
  const { data: ms } = me ? await supabase.from("memberships").select("id, status, start_date, next_bill_date, classes_remaining, plan_id").eq("person_id", me.id).in("status", ["active", "frozen", "past_due"]).limit(1).maybeSingle() : { data: null };
  const [plansMap, frz] = ms ? await Promise.all([ownPlans(ctx.gymId, [ms]), freezeStatus([ms.id], ctx.settings.rules)]) : [null, null];
  const planName = ms ? plansMap?.get(ms.plan_id ?? "")?.name ?? null : null;
  const freezesLeft = ms ? frz?.get(ms.id)?.left ?? null : null;
  const jar = await cookies();
  const choices = MEMBER_CHOICES.filter((c) => c.key !== "store" || ctx.settings.rules.store_app_enabled !== false).map(({ key, label, hint }) => ({ key, label, hint }));
  const picked = pickTabs(jar.get("ui_tabs_app")?.value, choices.map((c) => ({ ...c, href: "", icon: "home" as const })), MEMBER_DEFAULT, MEMBER_MAX);
  return (
    <div className="space-y-5">
      {me ? <PhotoPicker personId={me.id} name={`${me.preferred_name || me.first_name} ${me.last_name}`.trim()} src={me.photo_url ?? null} />
        : <h1 className="text-2xl font-semibold tracking-tight">Me</h1>}
      <div className="rounded-2xl border border-line bg-surface" data-testid="me-membership">
        <Link href="/app/membership" className="flex items-center gap-3 p-4 pb-3 active:bg-bg rounded-t-2xl">
          <div className="flex-1">
            <p className="text-xs text-muted">Membership</p>
            <p className="text-lg font-semibold mt-0.5">{(ms ? planName ?? "Your membership" : null) ?? "No active plan"}</p>
            {ms && <p className={`text-sm ${ms.status === "past_due" ? "text-red-600 font-medium" : "text-muted"}`}>{ms.status === "frozen" ? "Frozen" : ms.status === "past_due" ? "Payment needs attention" : "Active"}{ms.classes_remaining != null ? ` · ${ms.classes_remaining} classes left` : ""}{ms.next_bill_date && ms.status === "active" ? ` · next bill ${new Date(`${ms.next_bill_date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</p>}
          </div>
          <ChevronRight size={18} className="text-muted" />
        </Link>
        {/* the things people come here for, one tap each */}
        <div className="flex gap-2 overflow-x-auto px-4 pb-4 scrollbar-none">
          {(ms ? [
            ...(ms.next_bill_date ? [{ href: "/app/membership?do=change", label: "Change plan" }] : []),
            ...(ms.next_bill_date && ms.status === "active" ? [{ href: "/app/membership?do=freeze", label: freezesLeft == null ? "Freeze" : `Freeze · ${freezesLeft} left` }] : []),
            ...(ms.status === "frozen" ? [{ href: "/app/membership", label: "Unfreeze" }] : []),
            { href: "/app/membership#card", label: "Payment card" },
            { href: "/app/invoices", label: "Invoices" },
          ] : [{ href: `/join/${ctx.gymSlug}`, label: "See plans" }, { href: "/app/invoices", label: "Invoices" }]).map((a) => (
            <Link key={a.label} href={a.href} className="inline-flex h-11 shrink-0 items-center rounded-full border border-line bg-bg px-4 text-sm font-medium active:bg-line">{a.label}</Link>
          ))}
        </div>
      </div>
      <Link href="/app/checkin" className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 active:bg-bg">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-ink text-white"><QrCode size={18} /></div>
        <div className="flex-1"><p className="font-medium">My check-in code</p><p className="text-xs text-muted">Scan it at the front desk tablet</p></div>
        <ChevronRight size={18} className="text-muted" />
      </Link>
      <Card>
        <ul className="divide-y divide-line">
          {[
            { href: "/app/account#display", label: "Display", hint: "Dark mode and your bottom tabs", icon: <Palette size={18} /> },
            { href: "/app/invoices", label: "Invoices", hint: "Every bill and receipt, save as PDF", icon: <Receipt size={18} /> },
            { href: "/app/messages", label: "Messages", hint: "Chat with the gym team", icon: <MessageCircle size={18} /> },
            { href: "/app/stats", label: "My stats", hint: "Streak, calendar and PR charts", icon: <BarChart3 size={18} /> },
            ...(ctx.settings.rules.store_app_enabled !== false ? [{ href: "/app/store", label: "Store", hint: "Shirts, drinks and gear", icon: <ShoppingBag size={18} /> }] : []),
            { href: "/app/challenges", label: "Challenges", hint: "Points and standings", icon: <Trophy size={18} /> },
            { href: "/app/refer", label: "Bring a friend", hint: "Share your invite link", icon: <Gift size={18} /> },
          ].map((r) => (
            <li key={r.href}>
              <Link href={r.href} className="flex items-center gap-3 px-4 min-h-14 py-2 active:bg-subtle">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-subtle text-muted" aria-hidden>{r.icon}</span>
                <span className="flex-1"><span className="block font-medium">{r.label}</span><span className="block text-sm text-muted">{r.hint}</span></span>
                <ChevronRight size={18} className="text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <InstallHint always />
      <Card className="p-4"><PushToggle /><TestInvite /></Card>
      <section id="display">
        <h2 className="font-semibold mb-2">Display</h2>
        <Card className="p-4"><DisplaySettings theme={themeOf(jar.get(THEME_COOKIE)?.value)} choices={choices} picked={picked} defaults={MEMBER_DEFAULT.filter((k) => choices.some((c) => c.key === k))} max={MEMBER_MAX} cookie="ui_tabs_app" fixed="Home and Me" /></Card>
      </section>
      <section>
        <h2 className="font-semibold mb-2">{family.length > 1 ? "Your family" : "Waiver"}</h2>
        <Card>
          <ul className="divide-y divide-line">
            {family.map((f) => {
              const age = ageFrom(f.birthday);
              return (
                <li key={f.id}>
                  <Link href={`/sign/${f.id}?back=/app/account`} className="flex items-center gap-3 px-4 py-3 active:bg-bg">
                    <div className="flex-1">
                      <p className="font-medium">{f.first_name} {f.last_name}{f.isMe ? " (you)" : ""}</p>
                      <p className="text-xs text-muted">{f.household_role === "child" ? `Child${age !== null ? `, ${age}` : ""}` : "Adult"}</p>
                    </div>
                    <Badge tone={f.waiver === "current" ? "green" : "yellow"}>{f.waiver === "current" ? "Waiver signed" : f.waiver === "outdated" ? "Re-sign waiver" : "Sign waiver"}</Badge>
                    <ChevronRight size={16} className="text-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </section>
      {family.some((f) => !f.birthday) && (
        <section>
          <h2 className="font-semibold mb-2">Birthdays</h2>
          <Card className="p-4 space-y-4">
            <p className="text-sm text-muted">Some classes are for certain ages (like youth classes), so we need a birthday to book them.</p>
            {family.filter((f) => !f.birthday).map((f) => <BirthdayForm key={f.id} personId={f.id} name={f.isMe ? null : f.first_name} />)}
          </Card>
        </section>
      )}
      {me && (
        <section>
          <h2 className="font-semibold mb-2">Community</h2>
          <Card className="p-4"><CommunityForm personId={me.id} shoutouts={!!me.shoutouts_opt_in} rosterPhoto={me.roster_photo !== false} hasPhoto={!!me.photo_url} /></Card>
        </section>
      )}
      {me && (
        <section>
          <h2 className="font-semibold mb-2">Your details</h2>
          <Card className="p-4"><ProfileForm person={me} /></Card>
        </section>
      )}
      <SignOut />
    </div>
  );
}
