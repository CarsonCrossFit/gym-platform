import Link from "@/components/link";
import { supabaseServer } from "@/lib/supabase/server";
import { Avatar, Badge, Empty } from "@/components/ui";
import { CallButton } from "@/components/call-button";
import { callLength } from "@/lib/call-rules";
import { cn, prettyPhone } from "@/lib/utils";
import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Voicemail, Phone } from "lucide-react";
import type { GymContext } from "@/lib/context";

const FILTERS = [{ key: "all", label: "All" }, { key: "missed", label: "Missed" }, { key: "voicemail", label: "Voicemail" }, { key: "out", label: "Made" }];

type Row = {
  id: string; direction: string; status: string; outcome: string | null; from_number: string | null; to_number: string | null; created_at: string;
  duration_sec: number | null; recording_sec: number | null; is_voicemail: boolean; transcript: string | null; person_id: string | null; staff_user_id: string | null;
  people: { first_name: string; last_name: string; photo_url: string | null } | null;
};

function when(iso: string, tz: string) {
  const d = new Date(iso);
  const sameDay = d.toLocaleDateString("en-US", { timeZone: tz }) === new Date().toLocaleDateString("en-US", { timeZone: tz });
  return sameDay ? d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }) : d.toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Messages > Calls: every call through the gym number, newest first, with voicemails to play and a call-back button. */
export async function CallsTab({ ctx, filter, staffName }: { ctx: GymContext; filter?: string; staffName: Map<string, string> }) {
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const f = FILTERS.some((x) => x.key === filter) ? filter! : "all";
  const supabase = await supabaseServer();
  let q = supabase.from("calls").select("id, direction, status, outcome, from_number, to_number, created_at, duration_sec, recording_sec, is_voicemail, transcript, person_id, staff_user_id, people(first_name, last_name, photo_url)")
    .eq("gym_id", ctx.gymId).neq("status", "test").order("created_at", { ascending: false }).limit(100);
  if (f === "missed") q = q.eq("direction", "in").in("outcome", ["missed", "voicemail"]);
  if (f === "voicemail") q = q.eq("direction", "in").eq("is_voicemail", true);
  if (f === "out") q = q.eq("direction", "out");
  const { data } = await q;
  const rows = (data ?? []) as unknown as Row[];
  return (
    <section className="rounded-2xl border border-line bg-surface" data-testid="calls-list">
      <div className="flex gap-1 overflow-x-auto scrollbar-none p-3 border-b border-line">
        {FILTERS.map((x) => (
          <Link key={x.key} href={`/admin/messages?tab=calls${x.key === "all" ? "" : `&cf=${x.key}`}`} scroll={false}
            className={cn("h-8 px-3 rounded-full text-sm font-medium inline-flex items-center whitespace-nowrap", f === x.key ? "bg-ink text-white" : "bg-zinc-100 text-muted hover:text-ink")}>{x.label}</Link>
        ))}
      </div>
      {!rows.length && <Empty icon={<Phone size={20} />} title="No calls yet" body="Calls to and from the gym number show up here once phone calls are on (Settings > Phone calls)." />}
      <ul className="divide-y divide-line">
        {rows.map((c) => {
          const inbound = c.direction === "in";
          const number = inbound ? c.from_number : c.to_number;
          const known = !!c.people && c.people.first_name !== "New caller";
          const name = known ? `${c.people!.first_name} ${c.people!.last_name}`.trim() : prettyPhone(number);
          const vm = inbound && (c.is_voicemail || c.outcome === "voicemail");
          const missed = inbound && !vm && c.outcome === "missed";
          const live = !c.outcome;
          const Icon = !inbound ? PhoneOutgoing : vm ? Voicemail : missed ? PhoneMissed : PhoneIncoming;
          const label = live ? "In progress" : !inbound ? (c.outcome === "answered" ? `Call · ${callLength(c.duration_sec)}` : c.outcome === "failed" ? "Didn't go through" : "No answer")
            : vm ? `Voicemail · ${callLength(c.recording_sec)}` : missed ? "Missed" : `Answered · ${callLength(c.duration_sec)}`;
          return (
            <li key={c.id} className="px-4 py-3 flex flex-wrap items-start gap-3" data-call-row={c.outcome ?? "live"}>
              <Avatar name={known ? name : "New caller"} src={c.people?.photo_url ?? null} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {c.person_id ? <Link href={`/admin/messages?c=${c.person_id}`} className="font-medium hover:underline">{name}</Link> : <span className="font-medium">{name}</span>}
                  <Badge tone={missed || vm ? "red" : live ? "blue" : "gray"}><Icon size={12} className="mr-1 inline" aria-hidden />{label}</Badge>
                  {c.people?.first_name === "New caller" && <Badge tone="yellow">New lead</Badge>}
                </div>
                <p className="text-xs text-muted mt-0.5">{when(c.created_at, tz)}{!inbound && c.staff_user_id ? ` · by ${staffName.get(c.staff_user_id) ?? "staff"}` : ""}{known && number ? <> · <span className="whitespace-nowrap">{prettyPhone(number)}</span></> : null}</p>
                {vm && <audio controls preload="none" src={`/api/calls/${c.id}/recording`} className="mt-2 h-10 w-72 max-w-full" />}
                {c.transcript && <p className="mt-1 text-sm text-ink/80 whitespace-pre-wrap">&ldquo;{c.transcript.trim()}&rdquo;</p>}
              </div>
              {c.person_id && number && (
                <CallButton personId={c.person_id} name={name} phone={number} aria-label={`Call ${name} back`}
                  className="inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm font-medium hover:bg-subtle"><Phone size={15} />Call back</CallButton>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
