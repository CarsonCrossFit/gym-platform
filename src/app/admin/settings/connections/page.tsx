import { requireContext, ADMIN } from "@/lib/context";
import { Card, Badge } from "@/components/ui";
import { siteUrl } from "@/lib/site";
import { TestEmailButton } from "./test-button";
import { TestTextButton } from "./test-text";
import Link from "@/components/link";
import { xeroConfigured, xeroStatus } from "@/lib/xero";
import { gymStripe, type GymStripe } from "@/lib/stripe";
import { oauthReady, refreshConnect } from "@/lib/stripe-connect";
import { StripeConnect } from "./stripe-connect";
import { TwilioConnect } from "./twilio-connect";
import { gymTwilio } from "@/lib/sms";
import { gymSender } from "@/lib/email";
import { supabaseAdmin } from "@/lib/supabase/server";
export const metadata = { title: "Connections" };

function Row({ title, on, children, onLabel = "Connected", offLabel = "Not connected" }: { title: string; on: boolean; children: React.ReactNode; onLabel?: string; offLabel?: string }) {
  return (
    <Card className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">{title}</h3>
        <Badge tone={on ? "green" : "gray"}>{on ? onLabel : offLabel}</Badge>
      </div>
      <div className="text-sm text-muted space-y-2">{children}</div>
    </Card>
  );
}

function Steps({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="rounded-xl border border-line bg-bg group">
      <summary className="cursor-pointer select-none min-h-11 flex items-center px-3 font-medium text-ink">{title}</summary>
      <ol className="list-decimal pl-8 pr-3 pb-3 space-y-1.5 text-ink/90">{children}</ol>
    </details>
  );
}
const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-surface border border-line px-1.5 py-0.5 text-xs break-all text-ink">{children}</code>;

export default async function Page({ searchParams }: { searchParams: Promise<{ stripe?: string; msg?: string }> }) {
  const ctx = await requireContext(ADMIN);
  const sp = await searchParams;
  let gs: GymStripe = await gymStripe(ctx.gymId);
  // back from Stripe's sign-up pages (or a periodic look): ask Stripe how the account is doing
  if (gs.account && !ctx.support && (sp.stripe === "back" || sp.stripe === "connected" || !gs.ready)) {
    try { gs = { ...gs, ...(await refreshConnect(ctx.gymId)) }; } catch { /* keep what we know */ }
  }
  const site = siteUrl();
  const email = !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  const emailHooks = !!process.env.RESEND_WEBHOOK_SECRET;
  const tw = await gymTwilio(ctx.gymId);
  const own = tw.own;   // every gym except the one the platform runs on connects its own accounts here
  const sms = !!tw.creds;
  const twLabel = own && sms ? (await supabaseAdmin().from("gym_secrets").select("label").eq("gym_id", ctx.gymId).eq("kind", "twilio").maybeSingle()).data?.label ?? null : null;
  const sender = await gymSender(ctx.gymId);
  const isOwner = ctx.role === "owner" && !ctx.support;
  const google = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "1";
  const stripe = !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  const stripeTest = process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_");
  const xeroKeys = xeroConfigured();
  const xero = xeroKeys && !!(await xeroStatus(ctx.gymId));
  return (
    <div className="space-y-4 max-w-2xl">
      {own ? <p className="text-sm text-muted">Card payments and texts go through accounts in your gym&apos;s own name, so the money and your number stay yours.</p>
        : <p className="text-sm text-muted">Keys are pasted into Vercel, never into this app, so they stay secret. After you add or change one, redeploy (Vercel &gt; Deployments &gt; ⋯ &gt; Redeploy) and this page updates.</p>}

      {own ? (
        <Row title="Texting (Twilio)" on={sms}>
          <p>Sends and receives texts in Messages, campaigns and automations, from your own number. Until it&apos;s connected, texts are saved as &ldquo;not sent&rdquo; so you can see what would have gone out.</p>
          {!sms && (
            <Steps title="Before you connect: set up Twilio (about 15 minutes, then a few days for approval)">
              <li>Sign up at <a className="underline" href="https://www.twilio.com/try-twilio" target="_blank" rel="noreferrer">twilio.com</a> and upgrade the account (add a card).</li>
              <li>Phone Numbers &gt; Buy a number: pick a local number with SMS.</li>
              <li>Messaging &gt; Regulatory Compliance &gt; A2P 10DLC: register your business and one campaign of type &ldquo;Mixed / Marketing&rdquo;. US carriers block unregistered texts, and approval takes a few days.</li>
              <li>Optional: Messaging &gt; Services, create a service with your number and the approved campaign, and use its SID (MG…) below instead of the number.</li>
              <li>Copy the Account SID and Auth Token from the Twilio Console home and fill in the form below. The app sets where incoming texts go for you.</li>
            </Steps>
          )}
          <TwilioConnect connected={sms} label={twLabel} owner={isOwner} />
          {sms && <TestTextButton disabled={false} />}
        </Row>
      ) : (
      <Row title="Texting (Twilio)" on={sms}>
        <p>Sends and receives texts in Messages, campaigns and automations. Until it&apos;s connected, texts are saved as &ldquo;not sent&rdquo; so you can see what would have gone out.</p>
        <Steps title="How to connect texting" open={!sms}>
          <li>Sign up at <a className="underline" href="https://www.twilio.com/try-twilio" target="_blank" rel="noreferrer">twilio.com</a> and upgrade the account (add a card).</li>
          <li>Phone Numbers &gt; Buy a number: pick a local number with SMS.</li>
          <li>Messaging &gt; Regulatory Compliance &gt; A2P 10DLC: register your business (Standard brand for an LLC) and one campaign of type &ldquo;Mixed / Marketing&rdquo;. Approval usually takes a few days, and US carriers block unregistered texts.</li>
          <li>Messaging &gt; Services &gt; create a service, add your number, and attach the approved campaign. Copy the service SID (starts with MG).</li>
          <li>In the service&apos;s Integration settings, set <b>Incoming messages</b> to &ldquo;Send a webhook&rdquo; with <Code>{site}/api/twilio/inbound</Code> and the <b>Status callback</b> to <Code>{site}/api/twilio/status</Code>.</li>
          <li>From the Twilio Console home, copy the Account SID and Auth Token.</li>
          <li>In Vercel &gt; your project &gt; Settings &gt; Environment Variables, add <Code>TWILIO_ACCOUNT_SID</Code>, <Code>TWILIO_AUTH_TOKEN</Code> and <Code>TWILIO_MESSAGING_SERVICE_SID</Code>. Redeploy.</li>
          <li>In Messages &gt; Settings, type your Twilio number under Texting number, then press the test button below.</li>
        </Steps>
        <TestTextButton disabled={!sms} />
      </Row>
      )}

      {own ? (
        <Row title="Email" on={email} onLabel="On" offLabel="Not available yet">
          <p data-testid="email-sender">Emails go out as <b className="text-ink">{sender.name}</b>{sender.email ? <>, and replies go to <b className="text-ink">{sender.email}</b>.</> : <>. Add your gym&apos;s email in <Link className="underline" href="/admin/settings">Settings</Link> so members&apos; replies reach you.</>}</p>
          <TestEmailButton disabled={!email} />
        </Row>
      ) : (
      <Row title="Email (Resend)" on={email}>
        <p>Sends invites, receipts, reminders, campaigns and automations from your own address. Until it&apos;s connected, invites give you a link to copy and send yourself.</p>
        {email ? <p>Sending from <span className="font-medium text-ink">{process.env.EMAIL_FROM}</span>.{emailHooks ? " Opens, bounces and spam reports are tracked." : " Add the webhook (step 6) to track opens and bounces."}</p> : null}
        <Steps title="How to connect email and your domain" open={!email}>
          <li>Sign up at <a className="underline" href="https://resend.com" target="_blank" rel="noreferrer">resend.com</a>.</li>
          <li>Domains &gt; Add domain. Use a sending subdomain like <Code>mail.yourgym.com</Code> so your normal inbox is untouched.</li>
          <li>Resend shows a few DNS records (an MX and TXT for sending, and a DKIM TXT). Open the place you bought the domain (GoDaddy, Squarespace, Cloudflare…) &gt; DNS, and add each record exactly as shown. Resend has a guide for each host.</li>
          <li>Also add a DMARC record: type TXT, name <Code>_dmarc</Code>, value <Code>v=DMARC1; p=none;</Code> (skip if you already have one). Gmail and Yahoo expect it for bulk mail.</li>
          <li>Back in Resend, press Verify. It can take from a few minutes to a few hours.</li>
          <li>Webhooks &gt; Add endpoint <Code>{site}/api/resend/webhook</Code> with all email events, and copy its signing secret.</li>
          <li>API Keys &gt; Create (sending access). In Vercel add <Code>RESEND_API_KEY</Code>, <Code>RESEND_WEBHOOK_SECRET</Code> and <Code>EMAIL_FROM</Code> (like <Code>Carson CrossFit &lt;hello@mail.yourgym.com&gt;</Code>). Redeploy, then send a test.</li>
        </Steps>
        <TestEmailButton disabled={!email} />
      </Row>
      )}

      {gs.direct ? (
        <Row title="Card payments (Stripe)" on={stripe} onLabel={stripeTest ? "Test mode" : "Live"}>
          <p>Charges memberships, packs and drop-ins, and handles failed-payment retries. In test mode no real money moves.</p>
        </Row>
      ) : (
        <Row title="Card payments (Stripe)" on={!!gs.account && gs.ready} onLabel={stripeTest ? "Connected (test mode)" : "Connected"} offLabel={gs.account ? "Almost there" : "Not connected"}>
          {sp.stripe === "error" && <p className="text-red-600" role="alert">{sp.msg || "Stripe didn't finish connecting. Try again."}</p>}
          <StripeConnect connected={!!gs.account} ready={gs.ready} via={gs.via} name={gs.name} due={gs.due} oauth={oauthReady()} owner={ctx.role === "owner" && !ctx.support} />
        </Row>
      )}
      <Row title="Accounting (Xero)" on={xero} offLabel={xeroKeys ? "Not connected" : "Not set up"}>
        <p>Sends each day&apos;s sales, refunds and Stripe fees to Xero as one journal, every night. {xero ? "Connected." : ""}</p>
        <Link href="/admin/settings/xero" className="font-medium text-ink hover:underline">{xero ? "Open Xero sync" : "Set up Xero sync"}</Link>
      </Row>
      <Row title="Google sign-in" on={google} onLabel="On" offLabel="Off">
        <p>Adds a &ldquo;Continue with Google&rdquo; button on the sign-in page. People still need to be invited first, using the same email as their Google account.</p>
      </Row>
    </div>
  );
}
