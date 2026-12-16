// One list of the back-office sections and Settings pages, used by the sidebar, the Settings menu and the Ctrl K search.
import type { Role } from "@/lib/types";

const DESK: Role[] = ["owner", "manager", "front_desk"];
const ADMIN: Role[] = ["owner", "manager"];

export type NavKey =
  | "today" | "people" | "leads" | "schedule" | "workouts" | "messages" | "billing" | "reports"
  | "marketing" | "store" | "staff" | "settings";

export const NAV_MAIN: { key: NavKey; href: string; label: string; roles: Role[]; words?: string }[] = [
  { key: "today", href: "/admin", label: "Today", roles: DESK, words: "dashboard home tasks" },
  { key: "people", href: "/admin/people", label: "People", roles: DESK, words: "members clients" },
  { key: "leads", href: "/admin/leads", label: "Leads", roles: DESK, words: "prospects intros crm" },
  { key: "schedule", href: "/admin/schedule", label: "Schedule", roles: DESK, words: "classes calendar bookings appointments" },
  { key: "workouts", href: "/admin/workouts", label: "Workouts", roles: DESK, words: "wod programming" },
  { key: "messages", href: "/admin/messages", label: "Messages", roles: DESK, words: "inbox texts email" },
  { key: "billing", href: "/admin/billing", label: "Billing", roles: DESK, words: "payments plans memberships invoices" },
  { key: "reports", href: "/admin/reports", label: "Reports", roles: DESK, words: "numbers revenue churn" },
];
export const NAV_MORE: typeof NAV_MAIN = [
  { key: "marketing", href: "/admin/marketing", label: "Marketing", roles: ADMIN, words: "campaigns automations landing pages" },
  { key: "store", href: "/admin/store", label: "Store", roles: DESK, words: "shop sell retail products" },
  { key: "staff", href: "/admin/staff", label: "Staff", roles: ADMIN, words: "coaches hours payroll" },
  { key: "settings", href: "/admin/settings", label: "Settings", roles: ADMIN, words: "preferences setup" },
];

export const SETTINGS_GROUPS: { title: string; items: { href: string; label: string; owner?: boolean; words?: string }[] }[] = [
  { title: "Your gym", items: [
    { href: "/admin/settings", label: "Gym & branding", words: "name logo color accent address" },
    { href: "/admin/settings/types", label: "Class & appointment types", words: "programs events class types appointment types personal training pt intro recovery services colors kilo" },
    { href: "/admin/settings/programs", label: "Workout levels & hours", words: "open hours rx scaled advanced intermediate beginner levels" },
    { href: "/admin/settings/rules", label: "Booking & billing rules", words: "cancel window late fee" },
    { href: "/admin/settings/waivers", label: "Waiver", words: "liability sign" },
    { href: "/admin/settings/website", label: "Website & widgets", words: "embed schedule widget" },
    { href: "/admin/settings/domain", label: "Web address", words: "domain subdomain url dns custom" },
  ] },
  { title: "Connections", items: [
    { href: "/admin/settings/connections", label: "Stripe, texting & email", words: "twilio stripe resend connections" },
    { href: "/admin/settings/calls", label: "Phone calls", words: "call voicemail ring forward twilio missed text back" },
    { href: "/admin/settings/xero", label: "Xero", words: "accounting books" },
  ] },
  { title: "Getting started", items: [
    { href: "/admin/settings/go-live", label: "Go-live", words: "launch kilo switch" },
    { href: "/admin/settings/import", label: "Import from Kilo", words: "csv upload fenyx" },
    { href: "/admin/settings/sample-data", label: "Sample data", owner: true, words: "demo wipe" },
  ] },
  { title: "Account", items: [
    { href: "/admin/settings/plan", label: "Plan & billing", owner: true, words: "subscription software" },
    { href: "/admin/settings/data", label: "Your data", owner: true, words: "export delete download" },
    { href: "/admin/settings/status", label: "Status", words: "errors health" },
    { href: "/admin/settings/audit", label: "Change history", owner: true, words: "audit log" },
    { href: "/admin/settings/style", label: "Style guide", owner: true, words: "design components colors" },
  ] },
];

export function settingsFor(isOwner: boolean) {
  return SETTINGS_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => isOwner || !i.owner) })).filter((g) => g.items.length);
}
