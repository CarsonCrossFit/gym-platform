"use client";
import { useEffect, useState } from "react";
import { CalendarPlus, QrCode, Dumbbell, Flame, Trophy, X } from "lucide-react";
import { Button } from "@/components/ui";

const KEY = "gymos-tour-v1";
const STEPS = [
  { icon: CalendarPlus, title: "Book your classes", body: "Tap Schedule at the bottom to see the week and save your spot. You'll get a reminder before class." },
  { icon: QrCode, title: "Check in when you arrive", body: "Tap Check in at the top and scan the code at the front desk, or just tell your coach." },
  { icon: Dumbbell, title: "Today's workout", body: "See the workout the night before. After class, log your score, see the leaderboard and fist-bump your friends." },
  { icon: Flame, title: "Your stats and PRs", body: "Your week streak, a calendar of your classes, Rx rate and PR charts. Tell your coach how you're feeling before class." },
  { icon: Trophy, title: "Challenges", body: "Join gym challenges and earn points for coming to class, logging scores and hitting PRs." },
];

/** A one-time 60-second tour for new members. Shows again with ?tour=1. */
export function AppTour({ name }: { name: string }) {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const force = new URLSearchParams(window.location.search).get("tour") === "1";
      if (force || !localStorage.getItem(KEY)) setStep(0);
    }, 400);
    return () => clearTimeout(t);
  }, []);
  if (step === null) return null;
  const done = () => { localStorage.setItem(KEY, new Date().toISOString()); setStep(null); };
  const s = STEPS[step];
  const Icon = s.icon;
  return (
    <div className="fixed inset-0 z-[100] bg-black/50 grid place-items-end sm:place-items-center p-3" role="dialog" aria-modal="true" aria-label="App tour" data-testid="app-tour">
      <div className="w-full max-w-sm rounded-3xl bg-surface p-5 shadow-[var(--shadow-float)]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-semibold text-muted">{step === 0 && name ? `Welcome, ${name}! ` : ""}{step + 1} of {STEPS.length}</span>
          <button type="button" className="grid h-11 w-11 -mr-3 -mt-2 place-items-center text-muted" onClick={done} aria-label="Skip the tour"><X size={18} /></button>
        </div>
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand-strong mb-3"><Icon size={28} /></div>
        <h2 className="text-xl font-black tracking-tight">{s.title}</h2>
        <p className="text-sm text-muted mt-1">{s.body}</p>
        <div className="mt-4 flex items-center gap-1.5">{STEPS.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-6 bg-brand" : "w-1.5 bg-line"}`} />)}</div>
        <div className="mt-4 flex gap-2">
          {step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
          <Button className="flex-1" onClick={() => (step === STEPS.length - 1 ? done() : setStep(step + 1))}>{step === STEPS.length - 1 ? "Let's go" : "Next"}</Button>
        </div>
      </div>
    </div>
  );
}
