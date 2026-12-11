"use client";
import { useEffect } from "react";

/** Remembers on this device which gym the screens are for, so the next screen can load that gym's settings sooner.
 *  Only a hint: the server always checks it against the gyms the person really belongs to. */
export function GymHint({ id }: { id: string }) {
  useEffect(() => {
    if (!document.cookie.split("; ").some((c) => c === `gym_hint=${id}`)) document.cookie = `gym_hint=${id}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, [id]);
  return null;
}
