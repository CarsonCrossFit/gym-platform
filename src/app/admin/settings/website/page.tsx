import { requireContext, ADMIN } from "@/lib/context";
import { Card, CardHeader } from "@/components/ui";
import { CopyField } from "@/components/dialog";
import { siteUrl } from "@/lib/site";

export const metadata = { title: "Website & widgets" };

/** Copy-and-paste pieces for the gym's own website. */
export default async function WebsitePage() {
  const ctx = await requireContext(ADMIN);
  const base = siteUrl(), slug = ctx.gymSlug;
  const sched = `<div id="class-schedule"></div>\n<script src="${base}/schedule.js" data-gym="${slug}" data-target="class-schedule" async></script>`;
  const intro = `<div id="intro-form"></div>\n<script src="${base}/embed.js" data-gym="${slug}" data-target="intro-form" async></script>`;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Class schedule widget" subtitle="Shows the next 7 days of classes on your website, with a Book an intro button." />
        <div className="px-5 pb-5 space-y-3 text-sm">
          <ol className="list-decimal pl-5 space-y-1 text-muted">
            <li>In your website editor (WordPress, Squarespace, Wix…), add a <b className="text-ink">Code</b> or <b className="text-ink">Embed HTML</b> block where the schedule should go.</li>
            <li>Paste the code below into it and save.</li>
            <li>To show only one program, add <code className="text-ink">data-program=&quot;crossfit&quot;</code> inside the script tag.</li>
          </ol>
          <pre className="whitespace-pre-wrap break-all rounded-xl bg-bg border border-line p-3 text-xs">{sched}</pre>
          <CopyField value={sched} />
          <a href={`${base}/embed/${slug}/schedule`} target="_blank" rel="noreferrer" className="inline-block font-medium hover:underline">Preview the schedule</a>
        </div>
      </Card>
      <Card>
        <CardHeader title="Book an intro form" subtitle="The free-intro booking form. New leads land in Leads." />
        <div className="px-5 pb-5 space-y-3 text-sm"><pre className="whitespace-pre-wrap break-all rounded-xl bg-bg border border-line p-3 text-xs">{intro}</pre><CopyField value={intro} /></div>
      </Card>
      <Card>
        <CardHeader title="Ready-made pages" subtitle="Link to these from your website menu. Prices come from plans marked 'Show online' in Billing > Plans." />
        <div className="px-5 pb-5 space-y-3 text-sm">
          <div><p className="font-medium mb-1">Pricing</p><CopyField value={`${base}/g/${slug}/pricing`} /></div>
          <div><p className="font-medium mb-1">Programs</p><CopyField value={`${base}/g/${slug}/programs`} /></div>
          <div><p className="font-medium mb-1">Book an intro</p><CopyField value={`${base}/intro/${slug}`} /></div>
        </div>
      </Card>
    </div>
  );
}
