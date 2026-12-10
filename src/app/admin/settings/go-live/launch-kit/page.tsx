import { requireContext, ADMIN } from "@/lib/context";
import { Card, Badge } from "@/components/ui";
import { PhoneFold } from "@/components/phone-fold";
import { siteUrl } from "@/lib/site";
import { membersWithoutLogin } from "@/lib/member-access";
import { GoLiveTabs } from "../tabs";
import { CopyText, Run } from "../client";
import { draftLaunchCampaign, grantLogins } from "../actions";
import { FAQ, launchTexts } from "../launch-text";
import { FileDown, Smartphone } from "lucide-react";

export const metadata = { title: "Launch kit" };
export const maxDuration = 300;

export default async function LaunchKitPage() {
  const ctx = await requireContext(ADMIN);
  const t = launchTexts(ctx.gymName);
  const app = `${siteUrl()}/app`;
  const show = (s: string) => s.replaceAll("{app_link}", app).replaceAll("{first_name}", "Jordan");
  const noLogin = (await membersWithoutLogin(ctx.gymId)).length;
  const faqText = FAQ.map((f) => `${f.q}\n${f.a}`).join("\n\n");

  return (
    <div className="space-y-5">
      <GoLiveTabs active="launch" />
      <Card className="p-5 space-y-1">
        <h2 className="text-lg font-bold">Member launch kit</h2>
        <p className="text-sm text-muted">Everything to tell members about the new app, in the order to do it. Send it a few days before the switch date, together with (or just after) the card links.</p>
      </Card>

      <PhoneFold header title="1. Let every member sign in" subtitle="Creates a login for each current member with an email. Nothing is emailed; they sign in with &quot;Email me a link&quot; when they get your announcement." defaultOpen>
        <div className="px-5 pb-5 flex flex-wrap items-center gap-4">
          {noLogin === 0 ? <Badge tone="green">Every current member can sign in</Badge> : (
            <>
              <p className="text-sm"><b data-testid="no-login-count">{noLogin}</b> member{noLogin === 1 ? "" : "s"} can&apos;t sign in yet.</p>
              <Run action={grantLogins} label="Set up their logins" busyLabel="Setting up…" variant="primary" testId="grant-logins" />
            </>
          )}
        </div>
      </PhoneFold>

      <PhoneFold header title="2. Announce it" subtitle="Ready to send. Make a draft campaign to all current members, check it, and send it from Marketing. Or copy the text.">
        <div className="px-5 pb-5 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Run action={draftLaunchCampaign.bind(null, "email")} label="Make the email campaign" testId="launch-email-draft" />
            <Run action={draftLaunchCampaign.bind(null, "sms")} label="Make the text campaign" testId="launch-text-draft" />
          </div>
          <CopyText title={`Email: ${t.emailSubject}`} text={show(t.email)} />
          <CopyText title="Text message" text={show(t.text)} />
          <p className="text-xs text-muted">Shown here with a sample name. Campaigns fill in each member&apos;s own first name and the app link. Texts only go to members who agreed to texts.</p>
        </div>
      </PhoneFold>

      <PhoneFold header title="3. Print the QR poster" subtitle="For the front desk, the whiteboard and the door. Members scan it to open the app.">
        <div className="px-5 pb-5 flex flex-wrap items-center gap-3">
          <a href="/api/golive/poster" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-surface text-ink font-medium hover:bg-subtle px-4 h-11" data-testid="poster-link"><FileDown size={18} />Open the poster (PDF)</a>
          <span className="text-sm text-muted">Letter size, in your brand color.</span>
        </div>
      </PhoneFold>

      <PhoneFold header title="Install steps (for the front desk)">
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-lg bg-subtle p-4 space-y-2">
            <p className="font-semibold inline-flex items-center gap-2"><Smartphone size={16} />iPhone (Safari)</p>
            <ol className="list-decimal pl-5 space-y-1 text-ink/90">
              <li>Open <span className="font-medium break-all">{app}</span> in Safari.</li>
              <li>Tap <b>Email me a link</b>, type their email, tap the link in the email.</li>
              <li>Tap the <b>Share</b> button (square with an arrow), then <b>Add to Home Screen</b>, then <b>Add</b>.</li>
              <li>Open it from the home screen and allow notifications when asked.</li>
            </ol>
          </div>
          <div className="rounded-lg bg-subtle p-4 space-y-2">
            <p className="font-semibold inline-flex items-center gap-2"><Smartphone size={16} />Android (Chrome)</p>
            <ol className="list-decimal pl-5 space-y-1 text-ink/90">
              <li>Open <span className="font-medium break-all">{app}</span> in Chrome.</li>
              <li>Tap <b>Email me a link</b>, type their email, tap the link in the email.</li>
              <li>Tap the <b>⋮</b> menu, then <b>Install app</b> (or <b>Add to Home screen</b>).</li>
              <li>Open it from the home screen and allow notifications when asked.</li>
            </ol>
          </div>
        </div>
      </PhoneFold>

      <PhoneFold header title="FAQ" subtitle="For the front desk, or paste it into an email or your website.">
        <div className="px-5 pb-5 space-y-4">
          <dl className="space-y-3 text-sm">
            {FAQ.map((f) => (
              <div key={f.q}><dt className="font-semibold">{f.q}</dt><dd className="text-muted mt-0.5">{f.a}</dd></div>
            ))}
          </dl>
          <CopyText title="Copy the whole FAQ" text={faqText} />
        </div>
      </PhoneFold>
    </div>
  );
}
