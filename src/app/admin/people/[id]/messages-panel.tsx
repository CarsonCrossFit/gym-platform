import Link from "next/link";
import { Card, CardHeader, Badge } from "@/components/ui";
import { MessageList, Composer } from "@/components/thread";
import { getThread } from "@/lib/inbox";
import type { GymContext } from "@/lib/context";
import { fmtDateTime } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

/** Person profile > Messages: the same conversation as the inbox, plus their opt-in history. */
export async function MessagesPanel({ ctx, personId }: { ctx: GymContext; personId: string }) {
  const t = await getThread(ctx, personId);
  if (!t) return null;
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-4 items-start">
      <Card className="overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <p className="font-semibold">Conversation</p>
          <Link href={`/admin/messages?c=${personId}`} className="text-sm text-brand-strong inline-flex items-center gap-1 min-h-10">Open in inbox<ExternalLink size={14} /></Link>
        </div>
        <MessageList messages={t.messages} tz={tz} personId={t.threadPerson.id} className="max-h-[60dvh] min-h-48 bg-bg" />
        <Composer person={t.threadPerson} replies={t.replies} preview={t.preview} />
      </Card>
      <Card>
        <CardHeader title="Can we message them?" />
        <div className="px-5 pb-5 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span>Texts</span>
            {t.person.sms_opted_out_at ? <Badge tone="red">Off: replied STOP</Badge> : t.person.sms_opt_in ? <Badge tone="green">Opted in</Badge> : <Badge tone="gray">Not opted in</Badge>}
          </div>
          {t.person.sms_opt_in && t.person.sms_opt_in_at && <p className="text-xs text-muted -mt-2">Since {fmtDateTime(t.person.sms_opt_in_at, tz)}{t.person.sms_opt_in_source ? ` · ${t.person.sms_opt_in_source}` : ""}</p>}
          <div className="flex items-center justify-between gap-2">
            <span>Marketing email</span>
            {t.person.email_unsubscribed_at ? <Badge tone="yellow">Unsubscribed</Badge> : t.person.email ? <Badge tone="green">OK</Badge> : <Badge tone="gray">No email</Badge>}
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted mb-1.5">History</p>
            {t.consent.length === 0 ? <p className="text-xs text-muted">No changes recorded yet.</p> : (
              <ul className="space-y-1.5">
                {t.consent.map((c, i) => (
                  <li key={i} className="text-xs"><span className="font-medium">{c.channel === "sms" ? "Texts" : "Email"} {c.action === "opt_in" ? "on" : "off"}</span> · {c.source} · <span className="text-muted">{fmtDateTime(c.created_at, tz)}</span></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
