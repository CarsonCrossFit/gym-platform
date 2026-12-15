import Link from "@/components/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { requireContext, ADMIN } from "@/lib/context";
import { supabaseServer } from "@/lib/supabase/server";
import { PageHeader, Card, CardHeader, Badge, Empty } from "@/components/ui";
import { SetCrumb } from "@/components/breadcrumbs";
import { siteUrl } from "@/lib/site";
import { fmtDay } from "@/lib/time";
import { Users2 } from "lucide-react";
import { PageEditor } from "./editor";

export const metadata = { title: "Landing page" };

export default async function LandingPageAdmin({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext(ADMIN);
  const { id } = await params;
  const supabase = await supabaseServer();
  const isNew = id === "new";
  const { data: pg } = isNew ? { data: null } : await supabase.from("landing_pages").select("*").eq("id", id).eq("gym_id", ctx.gymId).maybeSingle();
  if (!isNew && !pg) notFound();
  const { data: events } = await supabase.from("events").select("id, name, starts_on").eq("gym_id", ctx.gymId).order("starts_on", { ascending: false });
  const url = pg ? `${siteUrl()}/p/${ctx.gymSlug}/${pg.slug}` : null;
  const qr = url ? await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : null;
  const { data: signups } = pg?.tag
    ? await supabase.from("people").select("id, first_name, last_name, created_at, status").eq("gym_id", ctx.gymId).contains("tags", [pg.tag]).order("created_at", { ascending: false }).limit(25)
    : { data: [] as { id: string; first_name: string; last_name: string; created_at: string; status: string }[] };
  const tz = ctx.settings.contact.timezone || "America/Los_Angeles";
  return (
    <div>
      {pg && <SetCrumb id={pg.id} label={pg.title} />}
      <PageHeader title={pg ? pg.title : "New landing page"} subtitle="A simple sign-up page for an offer or event. Everyone who signs up becomes a lead." />
      <div className="grid xl:grid-cols-[1fr_320px] 2xl:grid-cols-[1fr_400px] gap-4 items-start">
        <PageEditor id={pg?.id ?? null} gymSlug={ctx.gymSlug} base={siteUrl()} events={events ?? []} initial={{
          slug: pg?.slug ?? "", title: pg?.title ?? "", headline: pg?.headline ?? "", subhead: pg?.subhead ?? "", bullets: (pg?.bullets as string[] | undefined) ?? [],
          details: pg?.details ?? "", image_url: pg?.image_url ?? "", cta_label: pg?.cta_label ?? "Save my spot", success_message: pg?.success_message ?? "",
          interest: pg?.interest ?? "", tag: pg?.tag ?? "", event_id: pg?.event_id ?? null, ask_phone: pg?.ask_phone ?? true, is_active: pg?.is_active ?? true,
        }} />
        {pg && (
          <div className="space-y-4">
            <Card className="p-4 text-center">
              <div className="mx-auto max-w-[180px] [&_svg]:w-full [&_svg]:h-auto" dangerouslySetInnerHTML={{ __html: qr! }} />
              <p className="text-xs text-muted mt-2">Print this for the front desk or a flyer</p>
            </Card>
            <Card>
              <CardHeader title="Sign-ups" subtitle={pg.tag ? `Everyone tagged “${pg.tag}”` : "Add a tag to track sign-ups"} />
              {!signups?.length ? <Empty icon={<Users2 size={20} />} title="No sign-ups yet" /> : (
                <ul className="divide-y divide-line">
                  {signups.map((p) => (
                    <li key={p.id}>
                      <Link href={`/admin/people/${p.id}`} className="flex items-center gap-2 px-4 py-2.5 hover:bg-zinc-50 min-h-12">
                        <span className="flex-1 font-medium truncate">{p.first_name} {p.last_name}</span>
                        <span className="text-xs text-muted">{fmtDay(p.created_at, tz)}</span>
                        {p.status === "active" && <Badge tone="green">Member</Badge>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
