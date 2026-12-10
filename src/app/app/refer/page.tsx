import QRCode from "qrcode";
import { requireContext } from "@/lib/context";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { Card, Badge } from "@/components/ui";
import { introLink } from "@/lib/crm";
import { gymBaseUrl } from "@/lib/domains";
import { money } from "@/lib/utils";
import { ShareLink } from "./share";
import { Gift, CalendarHeart } from "lucide-react";
import { siteUrl } from "@/lib/site";
import { fmtYmd } from "@/lib/time";

export const metadata = { title: "Bring a friend" };

type MemberEvent = { id: string; name: string; description: string | null; starts_on: string; ends_on: string; guest_passes: number; page_slug: string | null; used: number;
  guests: { first_name: string; waiver: boolean; came: boolean }[]; referral_code: string | null };

/** The member's personal referral link + QR. Friends who come in through it are credited to them. */
export default async function Refer() {
  const ctx = await requireContext();
  if (!ctx.personId) return <p className="text-muted">Your login isn&apos;t linked to a member profile yet. Ask the front desk.</p>;
  const supabase = await supabaseServer();
  const { data: me } = await supabase.from("people").select("first_name, referral_code").eq("id", ctx.personId).single();
  const link = introLink(ctx.gymSlug, me?.referral_code, await gymBaseUrl(ctx.gymId, ctx.gymSlug));
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b0b0c", light: "#ffffff" } });
  const r = ctx.settings.rules as Record<string, unknown>;
  const kind = String(r.referral_reward_kind ?? "credit");
  const reward = kind === "none" ? null : kind === "free_month" ? "a free month" : `${money(Number(r.referral_reward_cents ?? 5000))} off your next bill`;
  // Friends' first names + where they are. Service role, but only this member's referrals and only safe fields.
  const { data: friends } = await supabaseAdmin().from("leads").select("id, stage, created_at, people!leads_person_id_fkey(first_name)")
    .eq("gym_id", ctx.gymId).eq("referrer_person_id", ctx.personId).order("created_at", { ascending: false }).limit(50);
  const { data: rewards } = await supabase.from("referral_rewards").select("amount_cents, status").eq("referrer_id", ctx.personId);
  const earned = (rewards ?? []).filter((x) => x.status === "applied").reduce((a, x) => a + x.amount_cents, 0);
  const { data: evRows } = await supabase.rpc("member_events");
  const events = ((evRows ?? []) as MemberEvent[]).filter((e) => e.page_slug);
  return (
    <div className="space-y-5">
      {events.map((e) => {
        const left = Math.max(0, e.guest_passes - e.used);
        const evLink = `${siteUrl()}/p/${ctx.gymSlug}/${e.page_slug}?ref=${encodeURIComponent(e.referral_code ?? "")}`;
        return (
          <Card key={e.id} className="p-5 border-brand/40 bg-brand-soft/40">
            <div className="flex items-start gap-3">
              <CalendarHeart className="text-brand-strong shrink-0 mt-0.5" size={24} />
              <div className="min-w-0">
                <h2 className="font-bold text-lg leading-tight">{e.name}</h2>
                <p className="text-sm text-muted">{fmtYmd(e.starts_on)} to {fmtYmd(e.ends_on)}</p>
                {e.description && <p className="text-sm mt-1">{e.description}</p>}
                <p className="text-sm mt-2 font-medium">{left > 0 ? `You have ${left} guest pass${left === 1 ? "" : "es"} left.` : "You've used all your guest passes. Thanks for sharing!"}</p>
              </div>
            </div>
            {left > 0 && <ShareLink link={evLink} text={`Come work out with me at ${ctx.gymName} during ${e.name}. It's free!`} />}
            {e.guests.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {e.guests.map((g, i) => (
                  <li key={i} className="flex items-center justify-between rounded-lg bg-subtle px-3 py-2 text-sm">
                    <span className="font-medium">{g.first_name}</span>
                    {g.came ? <Badge tone="green">Came 🎉</Badge> : g.waiver ? <Badge tone="blue">Ready to go</Badge> : <Badge tone="gray">Signed up</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
      <div className="text-center">
        <Gift size={36} className="mx-auto text-brand-strong" />
        <h1 className="text-2xl font-bold tracking-tight mt-2">Bring a friend</h1>
        <p className="text-muted mt-1">Send your link. Your friend books a free intro{reward ? <>, and when they join you get <b className="text-ink">{reward}</b></> : null}.</p>
      </div>
      <Card className="p-5 text-center">
        <div className="mx-auto w-full max-w-[220px] [&_svg]:w-full [&_svg]:h-auto" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="text-xs text-muted mt-2">Friends can scan this with their camera</p>
        <ShareLink link={link} text={`Come try a free intro with me at ${ctx.gymName}!`} />
      </Card>
      <section>
        <h2 className="font-semibold mb-2">Your friends {earned > 0 && <span className="text-sm font-normal text-muted">· {money(earned)} earned</span>}</h2>
        {(friends ?? []).length === 0 ? <p className="text-sm text-muted">No one yet. Your first friend is one text away.</p> : (
          <ul className="space-y-2">
            {friends!.map((f) => (
              <li key={f.id} className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between">
                <span className="font-medium">{(f.people as unknown as { first_name: string }).first_name}</span>
                {f.stage === "won" ? <Badge tone="green">Joined 🎉</Badge> : f.stage === "lost" ? <Badge tone="gray">Not yet</Badge> : ["intro_booked", "intro_showed", "offer_made"].includes(f.stage) ? <Badge tone="violet">Tried an intro</Badge> : <Badge tone="blue">Invited</Badge>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
