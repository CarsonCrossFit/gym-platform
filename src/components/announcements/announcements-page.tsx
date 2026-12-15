import Link from "@/components/link";
import type { GymContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { Badge, ButtonLink, Card, CardHeader, Empty } from "@/components/ui";
import { localDate, fmtYmd } from "@/lib/time";
import { annStatus, type Announcement } from "@/lib/announcements";
import { AnnouncementForm, AnnouncementRowActions } from "./announcement-form";
import { Megaphone, Smartphone, Tv } from "lucide-react";

/** Post short notes (holiday hours, events, challenges) to the gym TV and the member app for a date range. */
export async function AnnouncementsPage({ ctx, base, sp }: { ctx: GymContext; base: string; sp: { edit?: string } }) {
  const supabase = await supabaseServer();
  const today = localDate(new Date(), ctx.settings.contact.timezone || "America/Los_Angeles");
  const { data } = await supabase.from("announcements").select("id, title, body, starts_on, ends_on, show_tv, show_app, is_visible, created_at")
    .eq("gym_id", ctx.gymId).order("starts_on", { ascending: false }).limit(100);
  const list = (data ?? []) as Announcement[];
  const editing = sp.edit ? list.find((a) => a.id === sp.edit) ?? null : null;
  const order = { "Showing now": 0, Scheduled: 1, Hidden: 2, Ended: 3 } as Record<string, number>;
  const sorted = [...list].sort((a, b) => order[annStatus(a, today).label] - order[annStatus(b, today).label]);
  const fmtRange = (a: Announcement) => `${fmtYmd(a.starts_on, { month: "short", day: "numeric" })}${a.ends_on ? ` – ${fmtYmd(a.ends_on, { month: "short", day: "numeric" })}` : " onward"}`;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_420px] items-start">
      <Card className="p-0 overflow-hidden">
        <div className="border-b border-line"><CardHeader title="Announcements" subtitle="Shown on the gym TV and the member app between the dates you pick." /></div>
        {!sorted.length ? <Empty icon={<Megaphone />} title="No announcements yet" body="Post holiday hours, events or a new challenge. It shows up on the TV and in the member app." /> : (
          <ul className="divide-y divide-line" data-testid="announcement-list">
            {sorted.map((a) => {
              const st = annStatus(a, today);
              return (
                <li key={a.id} className="p-4 flex flex-wrap items-start gap-3" data-ann={a.title}>
                  <div className="flex-1 min-w-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${base}?edit=${a.id}`} className="font-semibold hover:underline">{a.title}</Link>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    {a.body && <p className="text-sm text-muted mt-0.5 whitespace-pre-line line-clamp-2">{a.body}</p>}
                    <div className="text-xs text-muted mt-1 flex flex-wrap items-center gap-3">
                      <span>{fmtRange(a)}</span>
                      {a.show_tv && <span className="inline-flex items-center gap-1"><Tv size={12} />TV</span>}
                      {a.show_app && <span className="inline-flex items-center gap-1"><Smartphone size={12} />App</span>}
                    </div>
                  </div>
                  <AnnouncementRowActions id={a.id} visible={a.is_visible} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card className="p-0">
        <CardHeader title={editing ? "Edit announcement" : "New announcement"} action={editing ? <ButtonLink href={base} size="sm" variant="ghost">New instead</ButtonLink> : undefined} />
        <div className="px-5 pb-5"><AnnouncementForm a={editing} today={today} back={base} /></div>
      </Card>
    </div>
  );
}
