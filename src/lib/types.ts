export type Role = "owner" | "manager" | "front_desk" | "coach" | "member";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  front_desk: "Front desk / Sales",
  coach: "Coach",
  member: "Member",
};

export type PersonStatus = "lead" | "trial" | "active" | "frozen" | "past_due" | "cancelled" | "former";

export const STATUS_LABEL: Record<PersonStatus, string> = {
  lead: "Lead",
  trial: "Trial",
  active: "Active",
  frozen: "Frozen",
  past_due: "Past due",
  cancelled: "Cancelled",
  former: "Former",
};

export type Brand = {
  name?: string;
  short_name?: string;
  logo_url?: string | null;
  /** Square picture for the phone home-screen icon; falls back to the logo, then the initials. */
  icon_url?: string | null;
  /** The icon was made from the logo in Settings (so it is already safe for round Android masks). */
  icon_made?: boolean;
  /** Background behind the icon art; also the splash color when the app opens. */
  icon_bg?: string | null;
  icon_zoom?: number;
  accent_color?: string;
  tagline?: string;
};

export type Contact = {
  website?: string;
  address?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  phone?: string;
  email?: string;
  timezone?: string;
  lift_check_url?: string;
  google_review_url?: string;
  sms_number?: string;
};

export type Rules = Record<string, number | boolean | string>;

/** A class type or a service (see src/lib/event-types.ts). Optional fields are set on Settings > Class & appointment types. */
export type Program = {
  key: string; name: string; enabled: boolean; coming_soon?: boolean;
  color?: string | null; blurb?: string | null; custom?: boolean; type?: "class" | "appointment"; workouts?: boolean;
};

export type Settings = {
  gym_id: string;
  brand: Brand;
  contact: Contact;
  hours: Record<string, { open: string; close: string; closed: boolean }>;
  rules: Rules;
  programs: Program[];
};

export type Person = {
  id: string;
  gym_id: string;
  household_id: string | null;
  household_role: "adult" | "child";
  user_id: string | null;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  birthday: string | null;
  gender: string | null;
  photo_url: string | null;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  emergency_relation: string | null;
  email_opt_in: boolean;
  email_opt_in_at: string | null;
  email_opt_in_source: string | null;
  sms_opt_in: boolean;
  sms_opt_in_at: string | null;
  sms_opt_in_source: string | null;
  tags: string[];
  status: PersonStatus;
  risk: "green" | "yellow" | "red";
  joined_on: string | null;
  last_visit_at: string | null;
  injury_note: string | null;
  source: string | null;
  kilo_id: string | null;
  is_sample: boolean;
  archived_at: string | null;
  merged_into: string | null;
  foundations_status?: "not_required" | "required" | "complete" | "exempt";
  checkin_code?: string | null;
  created_at: string;
};
