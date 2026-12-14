"use client";
import { useEffect } from "react";
import { FOLD_COOKIE } from "@/lib/app-tabs";

/** Remembers which kinds of workout part (warm-up, cool-down...) a member folds, for every day after. */
export function FoldMemory({ initial }: { initial: string[] }) {
  useEffect(() => {
    const closed = new Set(initial);
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      const kind = d?.dataset?.foldKind;
      if (!kind) return;
      if (d.open) closed.delete(kind); else closed.add(kind);
      // the same kind further down the page follows along
      document.querySelectorAll<HTMLDetailsElement>(`details[data-fold-kind="${kind}"]`).forEach((x) => { if (x !== d && x.open !== d.open) x.open = d.open; });
      document.cookie = `${FOLD_COOKIE}=${[...closed].join(",")}; path=/; max-age=31536000; samesite=lax`;
    };
    document.addEventListener("toggle", onToggle, true);
    return () => document.removeEventListener("toggle", onToggle, true);
  }, [initial]);
  return null;
}
