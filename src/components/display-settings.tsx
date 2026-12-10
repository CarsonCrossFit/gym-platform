"use client";
// Me > Display (members) and coach Settings: light/dark/match phone, and which tabs sit in the bottom bar.
// Saved as cookies on this phone only, so the layout can draw the right look and tabs on first paint.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Moon, Smartphone, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { THEME_COOKIE, type ThemePref } from "@/lib/app-tabs";

type Choice = { key: string; label: string; hint: string };
const YEAR = 60 * 60 * 24 * 365;
const setCookie = (name: string, value: string) => { document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR}; samesite=lax`; };

export function DisplaySettings({ theme, choices, picked, defaults, max, cookie, fixed }: {
  theme: ThemePref; choices: Choice[]; picked: string[]; defaults: string[]; max: number; cookie: string; fixed: string;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [look, setLook] = useState<ThemePref>(theme);
  const [tabs, setTabs] = useState<string[]>(picked);
  const [note, setNote] = useState<string | null>(null);

  const chooseLook = (v: ThemePref) => {
    setLook(v); setCookie(THEME_COOKIE, v);
    start(() => router.refresh());
  };
  const saveTabs = (next: string[]) => {
    setTabs(next); setCookie(cookie, next.join(","));
    start(() => router.refresh());
  };
  const toggle = (key: string) => {
    if (tabs.includes(key)) {
      if (tabs.length === 1) { setNote("Keep at least one."); return; }
      setNote(null); saveTabs(tabs.filter((k) => k !== key));
    } else if (tabs.length >= max) {
      setNote(`You can pick up to ${max}. Untick one first.`);
    } else {
      setNote(null);
      // keep the bar in the same order as this list
      saveTabs(choices.map((c) => c.key).filter((k) => k === key || tabs.includes(k)));
    }
  };
  const isDefault = tabs.join(",") === defaults.join(",");

  const looks: { v: ThemePref; label: string; icon: React.ReactNode }[] = [
    { v: "light", label: "Light", icon: <Sun size={18} aria-hidden /> },
    { v: "dark", label: "Dark", icon: <Moon size={18} aria-hidden /> },
    { v: "auto", label: "Match phone", icon: <Smartphone size={18} aria-hidden /> },
  ];

  return (
    <div className="space-y-5" data-testid="display-settings">
      <div>
        <p className="font-medium">Look</p>
        <div role="radiogroup" aria-label="Look" className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-subtle p-1">
          {looks.map((l) => (
            <button key={l.v} type="button" role="radio" aria-checked={look === l.v} onClick={() => chooseLook(l.v)}
              className={cn("flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-sm font-medium",
                look === l.v ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted")}>
              {l.icon}<span>{l.label}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">Match phone follows your phone&apos;s dark mode setting.</p>
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-medium">Bottom tabs</p>
          <span className="text-sm text-muted">{tabs.length} of {max}</span>
        </div>
        <p className="text-sm text-muted">{fixed} always {fixed.includes(" and ") ? "stay" : "stays"}. Pick up to {max} more.</p>
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
          {choices.map((c) => {
            const on = tabs.includes(c.key);
            return (
              <li key={c.key}>
                <button type="button" role="checkbox" aria-checked={on} data-tab-choice={c.key} onClick={() => toggle(c.key)}
                  className="flex w-full items-center gap-3 px-3 min-h-14 py-2 text-left active:bg-subtle">
                  <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-md border", on ? "border-brand bg-brand text-brand-fg" : "border-line-strong")} aria-hidden>
                    {on && <Check size={16} strokeWidth={3} />}
                  </span>
                  <span className="flex-1"><span className="block font-medium">{c.label}</span><span className="block text-sm text-muted">{c.hint}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
        {note && <p role="status" className="mt-2 text-sm text-red-600">{note}</p>}
        {!isDefault && (
          <button type="button" onClick={() => { setNote(null); saveTabs(defaults); }} className="mt-2 min-h-11 text-sm font-medium text-brand-strong">Reset to default</button>
        )}
      </div>
    </div>
  );
}
