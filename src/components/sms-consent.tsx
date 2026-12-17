// The text-message consent wording carriers look for next to every "Text me" box (A2P 10DLC review):
// who is texting, what about, how often, that rates may apply, HELP and STOP, and links to the terms and privacy policy.
// The box itself must never be ticked for the person.

export function SmsConsentText({ gymName, slug, what = "reminders and updates" }: { gymName: string; slug: string; what?: string }) {
  return (
    <>
      Text me {what} from {gymName}. Message frequency varies. Msg &amp; data rates may apply. Reply HELP for help or STOP to opt out.{" "}
      <a href={`/g/${slug}/texts`} target="_blank" rel="noopener" className="underline">Text terms</a>{" · "}
      <a href={`/g/${slug}/privacy`} target="_blank" rel="noopener" className="underline">Privacy policy</a>
    </>
  );
}

export const SMS_HINT = "Message frequency varies. Msg & data rates may apply. Reply HELP for help or STOP to opt out.";
