import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { myFamily } from "@/lib/member";
import { tzOf, todayFor } from "@/lib/schedule";
import { addDays, fmtYmd } from "@/lib/time";
import { cn } from "@/lib/utils";
import { SlotPicker } from "./slots";
import { SetCrumb } from "@/components/breadcrumbs";

export default async function BookResource({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ d?: string; for?: string }> }) {
  const ctx = await requireContext();
  const { id } = await params;
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const tz = tzOf(ctx);
  const { data: r } = await supabase.from("resources").select("id, kind, name, description, slot_minutes").eq("id", id).eq("gym_id", ctx.gymId).eq("is_active", true).maybeSingle();
  if (!r) notFound();
  const today = todayFor(ctx);
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  const day = sp.d && days.includes(sp.d) ? sp.d : today;
  const { family } = await myFamily(ctx);
  const who = family.find((f) => f.id === sp.for) ?? family[0];
  const { data: slots } = await supabase.rpc("appointment_slots", { p_resource: id, p_day: day });
  const q = (o: Record<string, string>) => `/app/book/${id}?${new URLSearchParams({ d: day, ...(who && family.length > 1 ? { for: who.id } : {}), ...o })}`;
  return (
    <div className="space-y-4">
      <SetCrumb id={id} label={r.name} />
      <div><h1 className="text-2xl font-bold tracking-tight">{r.name}</h1>{r.description && <p className="text-sm text-muted">{r.description}</p>}</div>
      {family.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {family.map((f) => <Link key={f.id} href={q({ for: f.id })} className={cn("h-9 px-3.5 shrink-0 rounded-full border text-sm font-medium grid place-items-center", who?.id === f.id ? "bg-ink text-white border-ink" : "border-line bg-surface")}>{f.isMe ? "Me" : f.first_name}</Link>)}
        </div>
      )}
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 pb-1 scrollbar-none">
        {days.map((d) => (
          <Link key={d} href={q({ d })} className={cn("w-[52px] shrink-0 rounded-2xl border py-2 text-center", d === day ? "bg-brand text-brand-fg border-brand" : "bg-surface border-line")}>
            <span className="block text-[11px] font-medium opacity-80">{d === today ? "Today" : fmtYmd(d, { weekday: "short" })}</span>
            <span className="block text-lg font-bold leading-tight">{fmtYmd(d, { day: "numeric" })}</span>
          </Link>
        ))}
      </div>
      {who ? <SlotPicker resourceId={id} personId={who.id} name={r.name} tz={tz} slots={(slots ?? []) as { starts_at: string; available: boolean; reason: string | null }[]} />
        : <p className="text-sm text-muted">Your login isn&apos;t linked to a profile yet. Ask the front desk.</p>}
    </div>
  );
}
