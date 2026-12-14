// The bottom tabs people can pick for the member and coach apps (Me > Display / coach Settings).
// Shared by the server layouts (which read the choice from a cookie, so the right tabs show on first paint)
// and the settings screen. No server-only imports here.
export type TabIcon = "home" | "calendar" | "user" | "users" | "lift" | "admin" | "scan" | "chat" | "clock" | "board" | "store" | "trophy" | "chart" | "gift" | "megaphone" | "medal";
export type TabDef = { key: string; href: string; label: string; icon: TabIcon; hint: string; external?: boolean };

export const THEME_COOKIE = "ui_theme";
/** Which class type's workout Home and the Workout tab open on (picked on Home). */
export const WOD_PROGRAM_COOKIE = "ui_wod_program";
/** Workout part kinds a member folded away (e.g. "warmup,cooldown"); remembered for every day. */
export const FOLD_COOKIE = "ui_fold";
export type ThemePref = "light" | "dark" | "auto";
export const themeOf = (v: string | undefined): ThemePref => (v === "dark" || v === "auto" ? v : "light");

export const MEMBER_FIXED_FIRST: TabDef = { key: "home", href: "/app", label: "Home", icon: "home", hint: "" };
export const MEMBER_FIXED_LAST: TabDef = { key: "me", href: "/app/account", label: "Me", icon: "user", hint: "" };
export const MEMBER_CHOICES: TabDef[] = [
  { key: "schedule", href: "/app/schedule", label: "Schedule", icon: "calendar", hint: "Book classes" },
  { key: "workout", href: "/app/workout", label: "Workout", icon: "lift", hint: "Today's workout and scores" },
  { key: "prs", href: "/app/lifts", label: "PRs", icon: "trophy", hint: "Your lifts and personal records" },
  { key: "stats", href: "/app/stats", label: "Stats", icon: "chart", hint: "Streak, calendar and charts" },
  { key: "challenges", href: "/app/challenges", label: "Challenges", icon: "medal", hint: "Points and standings" },
  { key: "store", href: "/app/store", label: "Store", icon: "store", hint: "Shirts, drinks and gear" },
  { key: "checkin", href: "/app/checkin", label: "Check in", icon: "scan", hint: "Your check-in code" },
  { key: "messages", href: "/app/messages", label: "Messages", icon: "chat", hint: "Chat with the gym" },
  { key: "refer", href: "/app/refer", label: "Invite", icon: "gift", hint: "Bring a friend" },
];
export const MEMBER_DEFAULT = ["schedule", "workout", "prs"];
export const MEMBER_MAX = 3;

export const COACH_FIXED_FIRST: TabDef = { key: "today", href: "/coach", label: "Today", icon: "calendar", hint: "" };
export const COACH_CHOICES: TabDef[] = [
  { key: "workouts", href: "/coach/workouts", label: "Workouts", icon: "board", hint: "Program and publish" },
  { key: "members", href: "/coach/members", label: "Members", icon: "users", hint: "Look someone up" },
  { key: "hours", href: "/coach/hours", label: "My hours", icon: "clock", hint: "Log and check your hours" },
  { key: "challenges", href: "/coach/workouts/challenges", label: "Challenges", icon: "medal", hint: "Run gym challenges" },
  { key: "announcements", href: "/coach/workouts/announcements", label: "News", icon: "megaphone", hint: "Announcements for TV and app" },
  { key: "liftcheck", href: "", label: "Lift Check", icon: "lift", hint: "Form feedback app", external: true },
];
export const COACH_DEFAULT = ["workouts", "members", "hours", "liftcheck"];
export const COACH_MAX = 4;

/** The chosen keys from a cookie, kept to what's allowed, in the order picked; the default when empty. */
export function pickTabs(raw: string | undefined, choices: TabDef[], fallback: string[], max: number) {
  const allowed = new Set(choices.map((c) => c.key));
  const keys = [...new Set((raw ?? "").split(",").map((k) => k.trim()).filter((k) => allowed.has(k)))].slice(0, max);
  return keys.length ? keys : fallback.filter((k) => allowed.has(k)).slice(0, max);
}
