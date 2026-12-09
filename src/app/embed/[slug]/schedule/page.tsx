import { notFound } from "next/navigation";
import { ThemeStyle } from "@/components/theme";
import { EmbedHeight } from "@/components/embed-height";
import { publicSchedule } from "@/lib/public-gym";
import { fmtTime, fmtYmd, addDays } from "@/lib/time";
import { siteUrl } from "@/lib/site";
import { cn } from "@/lib/utils";

export const metadata = { title: "Class schedule", robots: { index: false } };

/** Class schedule for the gym's own website (iframe via /schedule.js). Every button says "Book an intro". */
export default async function EmbedSchedule({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ d?: string; program?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const data = await publicSchedule(slug, null, 7);
  if (!data) notFound();
  const days = Array.from({ length: data.days }, (_, i) => addDays(data.from, i));
  const day = sp.d && days.includes(sp.d) ? sp.d : days[0];
  const list = data.sessions.filter((s) => s.day === day && (!sp.program || s.program === sp.program));
  const intro = `${siteUrl()}/intro/${encodeURIComponent(slug)}`;
  const q = (d: string) => `?${new URLSearchParams({ d, ...(sp.program ? { program: sp.program } : {}) })}`;
  return (
    <div className="bg-transparent p-1 font-sans" data-embed-root>
      <ThemeStyle accent={data.gym.accent} />
      <EmbedHeight />
      <div className="flex gap-1.5 overflow-x-auto pb-2" role="tablist" aria-label="Day">
        {days.map((d) => (
          <a key={d} href={q(d)} role="tab" aria-selected={d === day}
            className={cn("shrink-0 rounded-xl border px-3 py-2 text-center min-w-16", d === day ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line text-ink")}>
            <span className="block text-xs font-medium">{fmtYmd(d, { weekday: "short" })}</span>
            <span className="block text-base font-bold">{fmtYmd(d, { day: "numeric" })}</span>
          </a>
        ))}
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-surface" data-testid="schedule-list">
        {list.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3">
            <span className="w-20 shrink-0 font-bold tabular-nums">{fmtTime(s.starts_at, data.gym.tz)}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold">{s.name}{s.ages && <span className="ml-2 text-xs font-semibold text-violet-700">{s.ages}</span>}</span>
              <span className="block text-sm text-muted truncate">{[s.coach && `Coach ${s.coach}`, s.room].filter(Boolean).join(" · ")}</span>
            </span>
            <span className={cn("text-xs shrink-0", s.spots_left <= 3 ? "text-orange-700 font-semibold" : "text-muted")}>{s.spots_left === 0 ? "Full" : `${s.spots_left} spots`}</span>
          </li>
        ))}
        {!list.length && <li className="px-4 py-6 text-center text-muted text-sm">No classes this day.</li>}
      </ul>
      <a href={intro} target="_top" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-brand text-brand-fg font-semibold">Book an intro</a>
      <p className="mt-2 text-center text-xs text-muted">New here? Start with a free intro. Members book in the app.</p>
    </div>
  );
}
