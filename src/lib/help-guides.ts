// One-page staff guides, one per role. Plain steps for the things each role does every day.
export type Guide = { key: string; title: string; who: string; intro: string; sections: { h: string; items: string[] }[] };

export const GUIDES: Guide[] = [
  {
    key: "owner", title: "Owner guide", who: "Owner",
    intro: "You see everything, including money. Most days you'll only need the Dashboard, Billing and Reports; the rest runs on its own.",
    sections: [
      { h: "Every morning", items: [
        "Dashboard: tap any card (paying members, money this month, at-risk members) to open the list behind it.",
        "My tasks: calls and follow-ups the app made for you (failed payments, members not showing up, leads to contact).",
        "Monday: the weekly health email lands in your inbox with members, money, failed payments, at-risk members and new leads.",
      ] },
      { h: "Money", items: [
        "Billing > Overview > Failed payments: who didn't pay and where they are in the reminder steps. Members get an update-card link automatically.",
        "A refund: open the person, find the payment in their billing, and press Refund. It goes back to their card in 5 to 10 days and shows in Reports.",
        "Plans and prices: Billing > Plans. Changing a price only affects new sales unless you move members over.",
        "Xero: yesterday's money is sent every night (Settings > Xero). Payroll: Staff > Payroll > export for Gusto.",
      ] },
      { h: "People and staff", items: [
        "Invite staff: Staff > Invite someone. Pick the role; coaches never see dollar amounts.",
        "Freeze, cancel or change a plan: open the person > Membership. The app follows your rules in Settings > Booking & billing rules.",
        "Approve hours: Staff > Hours to approve, then Payroll at the end of the pay period.",
      ] },
      { h: "When something looks wrong", items: [
        "Settings > Status shows whether payments, email and texting are working, and lists recent errors.",
        "Error alerts are emailed to you as they happen. Forward the email to whoever looks after the app.",
        "Settings > Audit log shows who changed what, and when.",
      ] },
    ],
  },
  {
    key: "manager", title: "Manager guide", who: "Manager",
    intro: "You run the gym day to day: people, schedule, leads, messages and marketing. Pay and some owner settings stay with the owner.",
    sections: [
      { h: "Every day", items: [
        "My tasks first: follow-ups for leads, at-risk members and failed payments, oldest first.",
        "Leads: drag a lead across the board as you contact them, book their intro, and mark them won when they join.",
        "Messages: one inbox for texts, emails and app chats. Use Saved replies… in a conversation for common answers.",
      ] },
      { h: "Schedule", items: [
        "Schedule > a class to see who's booked and the waitlist, check people in, or add someone to the class.",
        "Need a sub? The coach opens the class on their phone and taps Request a sub. Other coaches get the request and the first to say \"I'll take it\" gets it.",
        "Holidays: Schedule > Close the gym for a day.",
      ] },
      { h: "Marketing", items: [
        "Campaigns: pick who gets it (a segment), write the message, preview, send or schedule.",
        "Automations: welcome messages, birthday notes, win-backs. Read one before turning it on.",
        "Pages & events: landing pages for promos like Bring-a-Friend Week, with a sign-up form.",
      ] },
      { h: "Members", items: [
        "Add someone: People > Add person. For a new member, sell the plan from their profile.",
        "Kids: add them to the parent's household; the parent books and pays for them.",
        "Hours: clock in and out under Coach > My hours if you also coach.",
      ] },
    ],
  },
  {
    key: "front_desk", title: "Front desk guide", who: "Front desk",
    intro: "You check people in, sell memberships and store items, and answer messages. You won't see money totals or pay.",
    sections: [
      { h: "Checking people in", items: [
        "Open Check-in kiosk from the menu on the front-desk iPad. Members check themselves in there.",
        "Checking someone in by hand: open the class in Schedule and check them in there, or add them to the class first.",
        "Watch the tags on a person: Waiver missing, Payment issue, Injury note, New member, Birthday this week. A missing waiver blocks check-in until it's signed.",
      ] },
      { h: "Selling", items: [
        "New member: People > Add person, then Sell a plan on their profile. Card on file, a new card on the iPad, or cash.",
        "Drop-in or class pack: same steps, pick the pack.",
        "Store: Store > Sell. Pick items and how they pay: card, cash, or on their account (billed on the 1st).",
        "Moving a member's card from Kilo: open Settings > Go-live > Moving payments (or the link in their task) and use At desk on the iPad.",
      ] },
      { h: "Intros and leads", items: [
        "Walk-in who wants to try: Leads > Add lead, then book their intro class.",
        "After the intro: mark them showed or no-show, then join them up or set a follow-up.",
      ] },
      { h: "Messages", items: [
        "Answer texts and app chats in Messages. Use a saved reply if one fits.",
        "Payment problems: Billing > Overview > Failed payments has Copy update-card link for each person.",
      ] },
    ],
  },
  {
    key: "coach", title: "Coach guide", who: "Coach",
    intro: "Everything you need for class is on your phone. You'll see counts and attendance, never dollar amounts.",
    sections: [
      { h: "Before class", items: [
        "Today shows your classes. Tap one for the roster: who's booked, first-timers, injuries and notes.",
        "Workouts shows today's workout with your coach notes (members don't see those).",
        "Can't make it? Open the class and tap Request a sub. Other coaches get the request.",
      ] },
      { h: "During class", items: [
        "Check people in from the roster with one tap. Walk-ins: Add someone to this class, then check them in.",
        "Look for the tags: New member, Injury note, Youth, Birthday this week. Say hi to anyone new.",
        "Athlete tests (youth): Coach > Athlete tests to record sprint, jump and strength numbers.",
      ] },
      { h: "Your hours", items: [
        "My hours: classes you coached are added automatically. Clock in and out for anything else.",
        "Your pay rates and certifications are on the same screen. Tell the manager if something's wrong.",
      ] },
      { h: "Good to know", items: [
        "Members see the workout from its release time (set per workout) and log their scores in the app.",
        "Lift Check opens from the bottom bar if the gym has turned it on.",
      ] },
    ],
  },
];

export function guideFor(key: string) {
  return GUIDES.find((g) => g.key === key) ?? null;
}
