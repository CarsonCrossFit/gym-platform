import Link from "@/components/link";
import { cookies } from "next/headers";
import { requireContext, STAFF } from "@/lib/context";
import { Card } from "@/components/ui";
import { DisplaySettings } from "@/components/display-settings";
import { COACH_CHOICES, COACH_DEFAULT, COACH_MAX, THEME_COOKIE, pickTabs, themeOf } from "@/lib/app-tabs";
import { ChevronRight, LifeBuoy, ShieldCheck, Smartphone } from "lucide-react";

export const metadata = { title: "Settings" };

export default async function CoachSettingsPage() {
  const ctx = await requireContext(STAFF);
  const jar = await cookies();
  const all = COACH_CHOICES.filter((c) => c.key !== "liftcheck" || ctx.settings.contact.lift_check_url);
  const choices = all.map(({ key, label, hint }) => ({ key, label, hint }));
  const picked = pickTabs(jar.get("ui_tabs_coach")?.value, all, COACH_DEFAULT, COACH_MAX);
  const links = [
    { href: "/account/security", label: "Two-step sign-in", hint: "Add a code from your phone after your password", icon: <ShieldCheck size={18} /> },
    { href: "/app", label: "Member app", hint: "Book classes and log your own scores", icon: <Smartphone size={18} /> },
    { href: "/coach/help", label: "Help", hint: "How the coach app works", icon: <LifeBuoy size={18} /> },
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <section>
        <h2 className="font-semibold mb-2">Display</h2>
        <Card className="p-4"><DisplaySettings theme={themeOf(jar.get(THEME_COOKIE)?.value)} choices={choices} picked={picked} defaults={COACH_DEFAULT.filter((k) => all.some((c) => c.key === k))} max={COACH_MAX} cookie="ui_tabs_coach" fixed="Today" /></Card>
      </section>
      <Card>
        <ul className="divide-y divide-line">
          {links.map((r) => (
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
    </div>
  );
}
