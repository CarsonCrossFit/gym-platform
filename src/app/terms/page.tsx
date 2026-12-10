import { getProduct } from "@/lib/product";
import { LegalShell, Contact } from "./legal-shell";

export const dynamic = "force-dynamic";
export const metadata = { title: "Terms of service" };

export default async function TermsPage() {
  const p = await getProduct();
  const us = p.legalName;
  return (
    <LegalShell p={p} title="Terms of service">
      <p>These terms are an agreement between {us} (&quot;we&quot;, &quot;us&quot;) and the gym, studio or business that signs up for {p.name} (&quot;you&quot;, &quot;your gym&quot;). By creating an account or using {p.name}, you agree to them. If you sign up for a business, you confirm you&apos;re allowed to agree on its behalf.</p>

      <h2>1. The service</h2>
      <p>{p.name} is software for running a gym: memberships and billing, scheduling and booking, check-in, workouts, member communication, a store, staff hours and reports. Features depend on the plan you choose. We may improve, change or retire features; if we remove something important to a paid plan, we&apos;ll tell you in advance.</p>

      <h2>2. Your account</h2>
      <ul>
        <li>Keep sign-in details safe and give staff only the access they need. You&apos;re responsible for what happens under your gym&apos;s logins.</li>
        <li>Tell us straight away at <Contact p={p} /> if you think someone got into your account.</li>
        <li>You must be at least 18 to create a gym account.</li>
      </ul>

      <h2>3. Free trial, plans and payment</h2>
      <ul>
        <li>New gyms get a {p.trialDays}-day free trial. If you add a card during the trial, your first charge happens when the trial ends. If you don&apos;t, your gym&apos;s office screens become look-only at the end of the trial until you choose a plan.</li>
        <li>Plans renew automatically each month or year until cancelled. Prices are shown before you subscribe and are charged in US dollars through Stripe. Taxes may be added where required.</li>
        <li>You can change plans at any time; we adjust the charge for the rest of the period. A plan with a member limit can&apos;t be chosen while your gym is over that limit.</li>
        <li>If a payment fails, we&apos;ll email you and give you time to fix it. If it stays unpaid past the grace period, your office screens become look-only until it&apos;s paid. Your members and coaches can keep booking and training in the meantime.</li>
        <li>Cancelling stops the next renewal; you keep access until the end of the period you&apos;ve paid for. We don&apos;t refund partial periods unless the law requires it.</li>
        <li>We&apos;ll give you at least 30 days&apos; notice by email before a price change applies to you.</li>
      </ul>

      <h2>4. Payments from your members</h2>
      <p>Money from your members is processed by Stripe and paid into your own Stripe account. Stripe&apos;s own terms apply to that account, and Stripe, not us, holds those funds. You&apos;re responsible for your prices, refunds, disputes, chargebacks and taxes on what you sell. If a platform fee applies to member payments, we&apos;ll show it to you before it starts.</p>

      <h2>5. Texts and emails you send</h2>
      <p>When you send texts through your own Twilio account or emails through {p.name}, you&apos;re the sender. You&apos;re responsible for having your members&apos; permission to message them, honoring opt-outs (the app handles STOP replies and unsubscribe links for you), registering your number where carriers require it, and following the laws that apply to marketing messages.</p>

      <h2>6. Your data</h2>
      <ul>
        <li>Your gym&apos;s data, including your members&apos; details, is yours. You give us permission to store and process it only to run {p.name} for you, keep it secure, and provide support.</li>
        <li>You&apos;re responsible for having the right to collect the information you put in, including for members under 18, where a parent or guardian should provide consent.</li>
        <li>The owner can download all of the gym&apos;s data as spreadsheets at any time from Settings. After you cancel, you can still download it, and you can ask us to delete it. We delete it within 30 days of a confirmed request, except what we must keep by law (such as billing records).</li>
        <li>We handle personal information as described in our <a href="/privacy">privacy policy</a>.</li>
      </ul>

      <h2>7. Support access</h2>
      <p>Our team can look inside your gym only when your owner turns on support access in Settings. Support access is look-only, ends on its own after a few hours, and every visit is logged where your owner can see it.</p>

      <h2>8. Acceptable use</h2>
      <p>Don&apos;t use {p.name} to break the law, send spam, harass anyone, upload malware, try to get into other gyms&apos; data, overload or reverse-engineer the service, or resell it without our written agreement. We may suspend accounts that do, and will tell you why unless the law or safety prevents it.</p>

      <h2>9. Availability</h2>
      <p>We work to keep {p.name} running and backed up, but we can&apos;t promise it will always be available or error-free. Planned maintenance is announced in the app ahead of time where possible.</p>

      <h2>10. Disclaimers and limits</h2>
      <p>{p.name} is provided &quot;as is&quot;. To the extent the law allows, we disclaim implied warranties such as fitness for a particular purpose. Neither side is liable to the other for indirect or consequential losses, such as lost profits. Our total liability for any claim is limited to what you paid us for the service in the 12 months before the claim. Nothing here limits liability that can&apos;t be limited by law.</p>

      <h2>11. Ending the agreement</h2>
      <p>You can cancel at any time from Settings &gt; Plan &amp; billing. We may end the agreement with 30 days&apos; notice, or straight away if you seriously break these terms. Sections that by their nature should continue (payment owed, data, limits of liability) continue after it ends.</p>

      <h2>12. Changes to these terms</h2>
      <p>We may update these terms. For changes that matter, we&apos;ll email the gym owner at least 30 days before they take effect. Continuing to use {p.name} after that means you accept the new terms.</p>

      <h2>13. Law</h2>
      <p>These terms are governed by the laws of the State of {p.state}, USA. Any dispute will be handled in the state or federal courts located in {p.state}.</p>

      <h2>14. Contact</h2>
      <p>Questions about these terms: <Contact p={p} />.</p>
    </LegalShell>
  );
}
