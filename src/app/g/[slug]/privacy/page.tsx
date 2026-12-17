import Link from "@/components/link";
import { notFound } from "next/navigation";
import { PublicShell } from "../shell";
import { gymLegal, UPDATED } from "../legal";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const g = await gymLegal((await params).slug);
  return { title: g ? `Privacy policy · ${g.name}` : "Privacy policy" };
}

/** The gym's own privacy policy for members and people who contact it (the software's policy is at /privacy). */
export default async function GymPrivacy({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const g = await gymLegal(slug);
  if (!g) notFound();
  const reach = [g.email && `email ${g.email}`, g.phone && `call ${g.phone}`].filter(Boolean).join(" or ");
  return (
    <PublicShell o={g.o} active="legal">
      <article className="max-w-2xl space-y-5 leading-relaxed [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-8 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1" data-testid="gym-privacy">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Privacy policy</h1>
          <p className="text-sm text-muted mt-1">{g.name} · Last updated {UPDATED}</p>
        </div>
        <p>This policy explains what personal information {g.name} (&quot;we&quot;) collects from members, people who book an intro, and anyone who contacts us, how we use it, and your choices.</p>

        <h2>What we collect</h2>
        <ul>
          <li>Contact details: name, email, mobile number and address.</li>
          <li>Details for training safely: date of birth, emergency contact, signed waivers, and anything you tell us about injuries or how you&apos;re feeling.</li>
          <li>Membership details: your plan, bookings, check-ins, workout results and messages with us.</li>
          <li>Payments: cards are handled by our payment processor, Stripe. We keep payment records but never your full card number.</li>
          <li>Calls and texts with our gym number, including voicemails.</li>
        </ul>

        <h2>How we use it</h2>
        <ul>
          <li>To run your membership, classes and bookings, and to bill you for what you signed up for.</li>
          <li>To send the reminders and updates you asked for, and to answer your messages and calls.</li>
          <li>To keep you safe while training, and to meet our legal obligations.</li>
        </ul>

        <h2>Text messages</h2>
        <p>We text you only if you agreed to it (see our <Link href={`/g/${slug}/texts`} className="underline">text message terms</Link>). Message frequency varies, and message and data rates may apply. Reply STOP to opt out or HELP for help.</p>
        <p><b>No mobile information will be shared with third parties or affiliates for marketing or promotional purposes.</b> Text message opt-in data and consent are never shared with any third parties, except the service providers that deliver our messages for us.</p>

        <h2>Who we share it with</h2>
        <p>We don&apos;t sell your personal information. We share it only with service providers that help us run the gym, under contracts that limit how they use it: our gym management software and its hosting, Stripe for payments, and our email and text message providers. We may also share information when the law requires it.</p>

        <h2>Your choices</h2>
        <ul>
          <li>Update your details in the member app, or ask us to.</li>
          <li>Stop texts by replying STOP, and stop emails with the unsubscribe link in each one.</li>
          <li>Ask us for a copy of your information, or to correct or delete it{reach ? `: ${reach}` : ""}. We keep billing records as long as the law requires.</li>
          <li>California residents have rights under the CCPA/CPRA to know, delete and correct personal information. We don&apos;t sell or share personal information for advertising.</li>
        </ul>

        <h2>Keeping it safe</h2>
        <p>Your information is stored with access limited to our staff who need it, and payment card details stay with Stripe.</p>

        <h2>Contact</h2>
        <p>{g.name}{g.where ? `, ${g.where}` : ""}{g.phone ? ` · ${g.phone}` : ""}{g.email ? ` · ${g.email}` : ""}</p>
      </article>
    </PublicShell>
  );
}
