/** Body areas a member can flag before class (kept in wellness_checkins.pain). */
export const PAIN_AREAS = [
  ["neck", "Neck"], ["shoulder", "Shoulder"], ["elbow", "Elbow"], ["wrist", "Wrist / hand"], ["upper_back", "Upper back"],
  ["lower_back", "Lower back"], ["hip", "Hip"], ["knee", "Knee"], ["ankle", "Ankle"], ["foot", "Foot"], ["other", "Other"],
] as const;
export type PainKey = (typeof PAIN_AREAS)[number][0];
export const painLabel = (k: string) => PAIN_AREAS.find((a) => a[0] === k)?.[1] ?? k;
