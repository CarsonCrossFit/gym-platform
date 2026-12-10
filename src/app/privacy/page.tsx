import { getProduct } from "@/lib/product";
import { LegalShell, Contact } from "../terms/legal-shell";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy policy" };

export default async function PrivacyPage() {
  const p = await getProduct();
  const us = p.legalName;
  return (
    <LegalShell p={p} title="Privacy policy">
      <p>This policy explains what personal information {us} (&quot;we&quot;) handles in {p.name}, why, and the choices you have. It covers two groups: <b>gym owners and staff</b> who use {p.name} to run a gym, and <b>members</b> (and parents of young members) of gyms that use it.</p>

      <h2>Who is responsible</h2>
      <p>For member information, your gym is in charge: it decides what to collect and how to use it, and we process it on the gym&apos;s behalf. If you&apos;re a member, contact your gym first about your information; we&apos;ll help them respond. For gym owner and staff accounts, and for how we run the service itself, we are responsible.</p>

      <h2>What we collect</h2>
      <ul>
        <li><b>Account details:</b> name, email, phone and role for owners and staff; the gym&apos;s name, address, time zone and settings.</li>
        <li><b>Member information your gym enters or members provide:</b> contact details, date of birth (for age-based classes), emergency contact, waivers signed, memberships, bookings, check-ins, workout scores and lifts, wellness check-ins, messages and notes, store purchases, and for young members, the parent or guardian linked to them.</li>
        <li><b>Payments:</b> card payments are handled by Stripe. We store payment records (amount, date, status, last four digits and card brand) but never full card numbers.</li>
        <li><b>Usage and device information:</b> sign-in times, pages used, error reports and IP addresses, used to keep the service secure and working.</li>
        <li><b>Cookies:</b> only the ones needed to keep you signed in and remember which gym you&apos;re working in. We don&apos;t use advertising cookies.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To provide {p.name}: bookings, billing, check-in, workouts, reminders and the other features your gym uses.</li>
        <li>To send the messages your gym sets up, and service emails to owners (billing, security, important changes).</li>
        <li>To keep the service secure, prevent abuse, fix problems and improve features.</li>
        <li>To meet legal obligations, such as keeping billing records.</li>
      </ul>
      <p>We don&apos;t sell personal information, and we don&apos;t use members&apos; information to advertise to them.</p>

      <h2>Who we share it with</h2>
      <p>Only with service providers that help us run {p.name}, under contracts that limit their use of it:</p>
      <ul>
        <li>Supabase (database and sign-in) and Vercel (hosting), in the United States.</li>
        <li>Stripe (card payments, including your gym&apos;s own Stripe account).</li>
        <li>Resend (email) and Twilio (text messages, through your gym&apos;s own Twilio account where connected).</li>
        <li>Xero, only if your gym connects it, for daily sales totals.</li>
        <li>Anthropic, only if your gym uses the optional programming import with an API key, for the workout PDF it uploads.</li>
      </ul>
      <p>We may also share information if the law requires it, to protect people&apos;s safety, or as part of a sale or merger of our business (with notice to you).</p>

      <h2>How long we keep it</h2>
      <p>We keep a gym&apos;s information while its account is open. After a gym cancels, the owner can still download it, and we delete it within 30 days of the owner asking us to, apart from records we must keep by law. Backups roll off on their own schedule.</p>

      <h2>How we protect it</h2>
      <p>Every gym&apos;s data is kept separate and checked by the database on every request. Connections are encrypted, saved credentials for other services are encrypted, and our team can only look inside a gym when its owner turns on look-only support access, which is logged.</p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>Members can update their details in the app, turn off marketing texts by replying STOP, and unsubscribe from emails with the link in each one.</li>
        <li>You can ask to see, correct or delete your information, or ask what we hold. Members should start with their gym; owners and staff can contact us at <Contact p={p} />.</li>
        <li>California residents have rights under the CCPA/CPRA, including to know, delete and correct personal information and not to be discriminated against for using these rights. We don&apos;t sell or share personal information for cross-context advertising.</li>
      </ul>

      <h2>Children</h2>
      <p>Gyms can run youth programs. Information about members under 18 is added by the gym or by a parent or guardian, and parents book for their own children. If you believe we hold information about a child without a parent&apos;s permission, contact the gym or us and we&apos;ll help remove it.</p>

      <h2>Changes</h2>
      <p>We&apos;ll post any changes here and update the date at the top. For significant changes, we&apos;ll email gym owners before they take effect.</p>

      <h2>Contact</h2>
      <p>Questions about privacy: <Contact p={p} />.</p>
    </LegalShell>
  );
}
