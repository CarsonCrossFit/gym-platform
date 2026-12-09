// Member launch kit wording. Merge fields like {first_name} and {app_link} are filled in per person when sent.

export function launchTexts(gymName: string) {
  const emailSubject = `${gymName} has its own app now`;
  const email = `Hi {first_name},

Big news: ${gymName} has its own app. From now on you'll book classes, check in, see the workout, track your lifts and manage your membership there instead of Kilo.

Get it in two minutes:
1. Open {app_link} on your phone.
2. Tap "Email me a link" and type this email address. Tap the link we send you and you're in (you can set a password later under Account).
3. Add it to your home screen so it works like any other app:
   • iPhone: tap the Share button in Safari, then "Add to Home Screen".
   • Android: tap the ⋮ menu in Chrome, then "Install app" (or "Add to Home screen").

Your membership, class history and bookings are already in there.

About payments: if we've asked you to re-confirm your card, please use the link in that message. You won't be charged twice.

Questions? Reply to this email or ask us at the front desk. See you in class!`;
  const text = `${gymName}: we have our own app now! Book classes, check in and see the workout at {app_link} (tap "Email me a link" and use your email, then Add to Home Screen). Questions? Just reply. Reply STOP to opt out.`;
  return { emailSubject, email, text };
}

export const FAQ: { q: string; a: string }[] = [
  { q: "Do I need to download anything from the App Store?", a: "No. Open the link on your phone, sign in, and add it to your home screen. It then opens like any other app, full screen, with notifications if you turn them on." },
  { q: "How do I sign in?", a: "Tap \"Email me a link\" and type the email address the gym has for you. Tap the link in that email and you're in. You can set a password later under Account. If the email doesn't arrive, check spam or ask the front desk to check your address." },
  { q: "Is my membership the same?", a: "Yes. Same plan, same price, same billing day. Your class history and bookings came across from Kilo." },
  { q: "Will I be charged twice?", a: "No. Kilo stops charging you on the switch date and the new app takes over from your next normal billing day." },
  { q: "Why do I need to add my card again?", a: "Card details can't always be moved between systems. Adding it takes a minute through Stripe, the same secure company that handles payments for millions of businesses. The gym never sees your card number." },
  { q: "How do I book a class?", a: "Tap Schedule, pick a class, tap Book. You can cancel from the same screen. Late-cancel and no-show rules are the same as before." },
  { q: "How do I check in?", a: "Tap Check in when you arrive, or scan the QR code at the front desk." },
  { q: "Can I book for my kids?", a: "Yes. Parents see their kids under their own account and can book them into youth classes." },
  { q: "Where is the workout?", a: "Tap Workout on the home screen. It's released the evening before, and you can log your score and see the leaderboard." },
  { q: "Who do I ask for help?", a: "Reply to any of our emails or texts, message us in the app, or ask at the front desk." },
];
