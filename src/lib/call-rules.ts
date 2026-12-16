// Phone call settings for a gym (Settings > Phone calls). Plain data, safe for the browser too.
// Stored as flat keys in gym_settings.rules (calls_on, calls_ring_seconds, ...).

export type CallRules = {
  on: boolean;
  ringSeconds: number;
  forward: string;          // an extra number that also rings (front desk landline), optional
  greeting: string;         // read to callers before the voicemail beep
  textBack: boolean;        // text callers we missed
  textBackBody: string;
  record: boolean;          // record answered calls (callers are told)
};

export const DEFAULT_GREETING = "Thanks for calling {gym_name}. We can't get to the phone right now. Leave your name and number after the tone and we'll call you right back.";
export const DEFAULT_TEXT_BACK = "Hi, it's {gym_name}. Sorry we missed your call! How can we help? Reply here and we'll get right back to you.";
export const RING_CHOICES = [15, 20, 25, 30] as const;

export function callRules(r: Record<string, unknown> | null | undefined): CallRules {
  const x = r ?? {};
  const ring = Number(x.calls_ring_seconds);
  return {
    on: x.calls_on === true,
    ringSeconds: Number.isFinite(ring) && ring >= 10 && ring <= 60 ? Math.round(ring) : 20,
    forward: typeof x.calls_forward === "string" ? x.calls_forward : "",
    greeting: typeof x.calls_greeting === "string" && x.calls_greeting.trim() ? x.calls_greeting : DEFAULT_GREETING,
    textBack: x.calls_text_back !== false,
    textBackBody: typeof x.calls_text_back_body === "string" && x.calls_text_back_body.trim() ? x.calls_text_back_body : DEFAULT_TEXT_BACK,
    record: x.calls_record === true,
  };
}

/** "3:07" */
export function callLength(sec: number | null | undefined) {
  const s = Math.max(0, Math.round(sec ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type CallOutcome = "answered" | "missed" | "voicemail" | "no_answer" | "failed";

/** One line for the conversation and the person's history. */
export function callSummary(c: { direction: string; outcome: string | null; duration_sec: number | null; recording_sec: number | null; is_voicemail: boolean; transcript: string | null }) {
  if (c.direction === "in") {
    if (c.outcome === "answered") return `Incoming call · ${callLength(c.duration_sec)}`;
    if (c.is_voicemail || c.outcome === "voicemail") return `Voicemail (${callLength(c.recording_sec)})${c.transcript ? `: "${c.transcript.trim()}"` : ""}`;
    return "Missed call";
  }
  if (c.outcome === "answered") return `Call · ${callLength(c.duration_sec)}`;
  if (c.outcome === "failed") return "Call didn't go through";
  return "Called, no answer";
}

/** What the person placing a click-to-call sees, step by step. */
export const OUT_STAGE: Record<string, string> = {
  calling_you: "Calling your phone…",
  ringing_you: "Your phone is ringing. Answer it.",
  you_answered: "Press 1 on your phone to start the call.",
  ringing_them: "Calling them now…",
  talking: "On the call",
  ended: "Call ended",
  you_missed: "Your phone didn't answer, so the call was stopped.",
  they_missed: "They didn't answer.",
  failed: "The call didn't go through.",
};
