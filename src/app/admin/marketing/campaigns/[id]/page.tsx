import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Badge, Avatar } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { channelLabel, describeFilter, type SegmentFilter } from "@/lib/comms-text";
import { fmtDateTime } from "@/lib/utils";
import { CampaignEditor } from "./editor";

export const metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: c } = await supabase.from("campaigns").select("*").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!c) notFound();
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const { data: segments } = await supabase.from("segments").select("id, name, filter").eq("gym_id", ctx.gymId).order("created_at");

  if (c.status === "sent") {
    const [{ data: stats }, { data: rows }] = await Promise.all([
      supabase.rpc("campaign_stats", { p_campaign: id }),
      supabase.from("activities").select("id, status, error, opened_at, clicked_at, people(id, first_name, last_name, photo_url)").eq("campaign_id", id).order("status").limit(300),
    ]);
    const s = (stats ?? {}) as Record<string, number> & { not_sent_reasons?: Record<string, number> };
    const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
    const tiles: [string, string | number, string?][] = [
      ["Sent to", s.recipients ?? 0, "people in the segment"],
      ["Delivered", c.channel === "push" ? s.sent ?? 0 : s.delivered ?? 0, c.channel === "sms" || c.channel === "email" ? pct(s.delivered ?? 0, s.sent ?? 0) + " of sent" : undefined],
      ...(c.channel === "email" ? [["Opened", s.opened ?? 0, pct(s.opened ?? 0, s.sent ?? 0)], ["Clicked", s.clicked ?? 0, pct(s.clicked ?? 0, s.sent ?? 0)]] as [string, number, string][] : []),
      ["Replied", s.replied ?? 0, "within 3 days"],
      ["Unsubscribed", s.unsubscribed ?? 0, "within 7 days"],
      ["Not sent", s.not_sent ?? 0, "no consent or contact info"],
    ];
    return (
      <div className="max-w-5xl space-y-4">
        <SetCrumb id={c.id} label={c.name} />
        <PageHeader title={c.name} subtitle={`${channelLabel(c.channel)} sent ${fmtDateTime(c.sent_at, tz)} to ${describeFilter(c.filter as SegmentFilter)}`} />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {tiles.map(([l, v, h]) => (
            <Card key={l} className="p-4"><p className="text-xs uppercase tracking-wide text-muted font-medium">{l}</p><p className="text-2xl font-semibold mt-1">{v}</p>{h && <p className="text-xs text-muted mt-0.5">{h}</p>}</Card>
          ))}
        </div>
        {s.queued ? <p className="text-sm text-muted">{s.queued} still sending (texts wait for quiet hours to end).</p> : null}
        {s.not_sent_reasons && Object.keys(s.not_sent_reasons).length > 0 && (
          <p className="text-sm text-muted">Not sent: {Object.entries(s.not_sent_reasons).map(([k, v]) => `${v} ${k}`).join(", ")}.</p>
        )}
        <Card>
          <CardHeader title="Message" />
          <div className="px-5 pb-5 text-sm whitespace-pre-wrap">{c.subject && <p className="font-semibold mb-1">{c.subject}</p>}{c.body}</div>
        </Card>
        <Card>
          <CardHeader title="Recipients" />
          <ul className="divide-y divide-line">
            {(rows ?? []).map((r) => {
              const p = r.people as unknown as { id: string; first_name: string; last_name: string; photo_url: string | null };
              return (
                <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                  <Avatar name={`${p.first_name} ${p.last_name}`} src={p.photo_url} size={28} />
                  <Link href={`/admin/people/${p.id}?tab=messages`} className="flex-1 text-sm hover:underline">{p.first_name} {p.last_name}</Link>
                  {r.clicked_at ? <Badge tone="green">Clicked</Badge> : r.opened_at ? <Badge tone="green">Opened</Badge> : null}
                  <Badge tone={r.status === "delivered" || r.status === "sent" ? "green" : r.status === "not_sent" ? "yellow" : r.status === "failed" ? "red" : "gray"}>
                    {r.status === "not_sent" ? `Not sent: ${r.error}` : r.status === "failed" ? "Failed" : r.status === "queued" ? "Waiting" : r.status === "delivered" ? "Delivered" : "Sent"}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-5xl">
      <SetCrumb id={c.id} label={c.name} />
      <PageHeader title={c.status === "scheduled" ? "Scheduled campaign" : "New campaign"} subtitle="Pick who, write it, send yourself a test, then send or schedule." />
      <CampaignEditor id={c.id} status={c.status} sendAt={c.send_at} tz={tz} me={ctx.personId}
        draft={{ name: c.name, channel: c.channel, subject: c.subject ?? "", body: c.body ?? "", segment_id: c.segment_id }}
        segments={(segments ?? []).map((s) => ({ id: s.id, name: s.name, description: describeFilter(s.filter as SegmentFilter), filter: s.filter as SegmentFilter }))} />
    </div>
  );
}
