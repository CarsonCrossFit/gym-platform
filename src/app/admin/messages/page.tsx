import Link from "@/components/link";
import { requireContext, DESK } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { listConversations, getThread } from "@/lib/inbox";
import { getDeskStaff } from "@/lib/leads";
import { Avatar, Badge, Empty, Tabs, PageHeader, statusTone } from "@/components/ui";
import { SetTail } from "@/components/breadcrumbs";
import { MessageList, Composer } from "@/components/thread";
import { cn, fullName, prettyPhone } from "@/lib/utils";
import { STATUS_LABEL, type PersonStatus } from "@/lib/types";
import { MessageSquare, MessageSquareText, Mail, Smartphone, Phone, Search, Inbox as InboxIcon } from "lucide-react";
import { ThreadHeaderActions, NewMessageButton, AutoRefresh, MarkRead } from "./client";
import { SettingsTab } from "./settings";
import { CallsTab } from "./calls";
import { callRules } from "@/lib/call-rules";

export const metadata = { title: "Messages" };

const FILTERS = [
  { key: "open", label: "Open" }, { key: "unread", label: "Unread" }, { key: "mine", label: "Mine" }, { key: "done", label: "Done" }, { key: "all", label: "All" },
];
const CH_ICON: Record<string, typeof Mail> = { text: MessageSquareText, email: Mail, app: Smartphone, call: Phone };

function when(iso: string, tz: string) {
  const d = new Date(iso);
  const sameDay = d.toLocaleDateString("en-US", { timeZone: tz }) === new Date().toLocaleDateString("en-US", { timeZone: tz });
  return sameDay ? d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
}

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ c?: string; f?: string; q?: string; tab?: string; new?: string; cf?: string }> }) {
  const ctx = await requireContext(DESK);
  const sp = await searchParams;
  const callsOn = callRules(ctx.settings.rules).on;
  const tab = sp.tab === "settings" && ["owner", "manager"].includes(ctx.role) ? "settings" : sp.tab === "calls" ? "calls" : "inbox";
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  const tabs = [{ key: "inbox", label: "Inbox" }, ...(callsOn || tab === "calls" ? [{ key: "calls", label: "Calls" }] : []),
    ...(["owner", "manager"].includes(ctx.role) ? [{ key: "settings", label: "Saved replies & settings" }] : [])];

  if (tab === "calls") {
    const staff = await getDeskStaff(ctx.gymId);
    return (
      <div className="space-y-4">
        <AutoRefresh seconds={10} />
        <PageHeader title="Messages" subtitle="Calls to and from the gym number." />
        <Tabs tabs={tabs} active="calls" base="/admin/messages" />
        <CallsTab ctx={ctx} filter={sp.cf} staffName={new Map(staff.map((s) => [s.user_id, s.name.split(" ")[0]]))} />
      </div>
    );
  }

  if (tab === "settings") {
    const supabase = await supabaseServer();
    const { data: replies } = await supabase.from("saved_replies").select("id, title, body").eq("gym_id", ctx.gymId).order("sort_order");
    return (
      <div className="space-y-4">
        <PageHeader title="Messages" subtitle="Texts, emails and app messages in one place." />
        <Tabs tabs={tabs} active="settings" base="/admin/messages" />
        <SettingsTab replies={replies ?? []} rules={ctx.settings.rules} contact={ctx.settings.contact} />
      </div>
    );
  }

  const filter = FILTERS.some((f) => f.key === sp.f) ? sp.f! : "open";
  const [convos, thread, staff] = await Promise.all([
    listConversations(ctx, { filter, q: sp.q }),
    sp.c ? getThread(ctx, sp.c) : Promise.resolve(null),
    getDeskStaff(ctx.gymId),
  ]);
  const link = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const merged = { f: filter === "open" ? undefined : filter, q: sp.q, c: sp.c, ...p };
    for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
    const s = u.toString();
    return `/admin/messages${s ? `?${s}` : ""}`;
  };
  const staffName = new Map(staff.map((s) => [s.user_id, s.name.split(" ")[0]]));

  return (
    <div className="space-y-3">
      <AutoRefresh seconds={10} />
      <div className={cn("flex flex-wrap items-center justify-between gap-3", thread && "hidden lg:flex")}>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Messages</h1>
          <p className="text-sm text-muted">Texts, emails and app messages in one conversation per person.</p>
        </div>
        <NewMessageButton startOpen={sp.new === "1"} />
      </div>
      <div className={cn(thread && "hidden lg:block")}><Tabs tabs={tabs} active="inbox" base="/admin/messages" /></div>

      <div className="grid lg:grid-cols-[340px_1fr] gap-4 lg:h-[calc(100dvh-14rem)] lg:min-h-[480px]">
        {/* conversation list */}
        <section aria-label="Conversations" className={cn("rounded-2xl border border-line bg-surface flex flex-col min-h-0", thread && "hidden lg:flex")}>
          <div className="p-3 space-y-2 border-b border-line">
            <form action="/admin/messages" className="relative">
              {filter !== "open" && <input type="hidden" name="f" value={filter} />}
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <input name="q" defaultValue={sp.q} placeholder="Search by name" aria-label="Search conversations"
                className="w-full h-10 rounded-lg border border-line bg-bg pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-brand" />
            </form>
            <div className="flex gap-1 overflow-x-auto scrollbar-none">
              {FILTERS.map((f) => (
                <Link key={f.key} href={link({ f: f.key === "open" ? undefined : f.key, c: undefined })} scroll={false}
                  className={cn("h-8 px-3 rounded-full text-sm font-medium inline-flex items-center whitespace-nowrap", filter === f.key ? "bg-ink text-white" : "bg-zinc-100 text-muted hover:text-ink")}>
                  {f.label}
                </Link>
              ))}
            </div>
          </div>
          <ul className="flex-1 overflow-y-auto divide-y divide-line">
            {convos.length === 0 && (
              <li><Empty icon={<InboxIcon size={20} />} title={filter === "open" ? "Inbox zero" : "Nothing here"} body="Texts and app messages from members and leads show up here." /></li>
            )}
            {convos.map((c) => {
              const Icon = CH_ICON[c.last_channel ?? "text"] ?? MessageSquareText;
              const active = c.person_id === sp.c;
              return (
                <li key={c.person_id}>
                  <Link href={link({ c: c.person_id })} scroll={false} aria-current={active ? "true" : undefined}
                    className={cn("flex gap-3 px-3 py-3 hover:bg-zinc-50", active && "bg-brand-soft hover:bg-brand-soft")}>
                    <Avatar name={`${c.first_name} ${c.last_name}`} src={c.photo_url} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className={cn("truncate text-sm", c.unread ? "font-bold" : "font-medium")}>{c.first_name} {c.last_name}</p>
                        <span className="text-xs text-muted shrink-0">{when(c.last_at, tz)}</span>
                      </div>
                      <p className={cn("text-sm truncate flex items-center gap-1", c.unread ? "text-ink" : "text-muted")}>
                        <Icon size={13} className="shrink-0 text-muted" aria-label={c.last_channel ?? "text"} />
                        {c.last_direction === "out" && <span className="text-muted">You:</span>}{c.last_preview}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        <Badge tone={statusTone[c.person_status] ?? "gray"}>{STATUS_LABEL[c.person_status as PersonStatus] ?? c.person_status}</Badge>
                        {c.assigned_to && <span className="text-xs text-muted">→ {staffName.get(c.assigned_to) ?? "Staff"}</span>}
                        {c.unread > 0 && <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-brand text-brand-fg text-xs font-bold grid place-items-center" aria-label={`${c.unread} unread`}>{c.unread}</span>}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {/* thread */}
        <section aria-label="Conversation" className={cn("rounded-2xl border border-line bg-bg flex flex-col min-h-0 overflow-hidden", !thread && "hidden lg:flex")}>
          {!thread ? (
            <div className="flex-1 grid place-items-center"><Empty icon={<MessageSquare size={20} />} title="Pick a conversation" body="Or start a new message with the button above." /></div>
          ) : (
            <>
              <SetTail label={fullName(thread.person)} />
              {(thread.convo?.unread ?? 0) > 0 && <MarkRead personId={thread.person.id} />}
              <header className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line bg-surface">
                <Avatar name={fullName(thread.person)} src={thread.person.photo_url} size={40} />
                <div className="min-w-0 flex-1 basis-48">
                  <Link href={`/admin/people/${thread.person.id}`} className="font-semibold hover:underline break-words">{fullName(thread.person)}</Link>
                  <p className="text-xs text-muted truncate">
                    {[prettyPhone(thread.person.phone), thread.person.email].filter(Boolean).join(" · ") || "No phone or email"}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge tone={statusTone[thread.person.status] ?? "gray"}>{STATUS_LABEL[thread.person.status as PersonStatus] ?? thread.person.status}</Badge>
                    {thread.person.sms_opted_out_at ? <Badge tone="red">Texts off (STOP)</Badge> : thread.person.sms_opt_in ? <Badge tone="green">Texts OK</Badge> : <Badge tone="gray">No text opt-in</Badge>}
                    {thread.person.email_unsubscribed_at && <Badge tone="yellow">Unsubscribed from email</Badge>}
                  </div>
                </div>
                <ThreadHeaderActions personId={thread.person.id} assigned={thread.convo?.assigned_to ?? null} status={thread.convo?.status ?? "open"} staff={staff} />
              </header>
              <MessageList messages={thread.messages} tz={tz} personId={thread.person.id} className="flex-1 min-h-[300px]" />
              <Composer key={thread.person.id} person={thread.threadPerson} replies={thread.replies} preview={thread.preview}
                defaultChannel={thread.messages.findLast((m) => m.direction === "in")?.kind === "app" ? "app" : thread.messages.findLast((m) => m.direction === "in")?.kind === "email" ? "email" : undefined} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
