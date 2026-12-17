import Link from "@/components/link";
import { notFound } from "next/navigation";
import { PublicShell } from "../shell";
import { gymLegal, UPDATED } from "../legal";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const g = await gymLegal((await params).slug);
  return { title: g ? `Text message terms · ${g.name}` : "Text message terms" };
}

/** The gym's text message program terms: what carriers check when they review the gym's texting registration. */
export default async function TextTerms({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const g = await gymLegal(slug);
  if (!g) notFound();
  const reach = [g.phone && `call ${g.phone}`, g.email && `email ${g.email}`].filter(Boolean).join(" or ");
  return (
    <PublicShell o={g.o} active="legal">
      <article className="max-w-2xl space-y-5 leading-relaxed [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-8 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1" data-testid="text-terms">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Text message terms</h1>
          <p className="text-sm text-muted mt-1">{g.name} · Last updated {UPDATED}</p>
        </div>

        <h2>What you&apos;ll get</h2>
        <p>When you agree to texts from {g.name}, we text you about:</p>
        <ul>
          <li>your free intro: confirmation, reminders, and following up to find a time;</li>
          <li>classes you book: confirmations, reminders and changes;</li>
          <li>your membership and account, such as a payment that didn&apos;t go through;</li>
          <li>replies to messages and calls you send us, including a text if we miss your call;</li>
          <li>occasional gym news, such as holiday hours or events.</li>
        </ul>

        <h2>How you sign up</h2>
        <p>Texts are only sent to people who ask for them. You agree by ticking this box, which is never ticked for you, on our <Link href={`/intro/${slug}`} className="underline">free intro form</Link>, when you join online, or in the member app&apos;s settings:</p>
        <div className="rounded-xl border border-line bg-surface p-4 text-sm flex gap-3 items-start" aria-label="Example of the sign-up box">
          <span className="mt-0.5 size-5 shrink-0 rounded border-2 border-line-strong" aria-hidden />
          <span>Text me about my intro and class times from {g.name}. Message frequency varies. Msg &amp; data rates may apply. Reply HELP for help or STOP to opt out. <span className="underline">Text terms</span> · <span className="underline">Privacy policy</span></span>
        </div>
        <p>You can also start a conversation by texting us. We only reply to what you asked about.</p>

        <h2>How often</h2>
        <p>Message frequency varies with your bookings and account, usually a few messages a week at most.</p>

        <h2>Costs</h2>
        <p>Message and data rates may apply, depending on your mobile plan. {g.name} doesn&apos;t charge for texts.</p>

        <h2>Stopping and help</h2>
        <ul>
          <li>Reply <b>STOP</b> to any text to stop receiving them. We&apos;ll send one message confirming you&apos;re unsubscribed, then no more texts.</li>
          <li>Reply <b>START</b> to sign up again.</li>
          <li>Reply <b>HELP</b> for help{reach ? `, or ${reach}` : ""}.</li>
        </ul>
        <p>Agreeing to texts is never a condition of buying anything from us.</p>

        <h2>Carriers</h2>
        <p>Mobile carriers aren&apos;t liable for delayed or undelivered messages.</p>

        <h2>Your privacy</h2>
        <p>We don&apos;t sell, rent or share your mobile number or your text sign-up with anyone for their marketing. See our <Link href={`/g/${slug}/privacy`} className="underline">privacy policy</Link>.</p>

        <h2>Contact</h2>
        <p>{g.name}{g.where ? `, ${g.where}` : ""}{g.phone ? ` · ${g.phone}` : ""}{g.email ? ` · ${g.email}` : ""}</p>
      </article>
    </PublicShell>
  );
}
