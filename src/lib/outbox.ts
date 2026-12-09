"use client";
import { useSyncExternalStore } from "react";

/**
 * Messages the person just sent from this browser, shown right away while the server queues
 * and sends them. Each one disappears once the real message shows up in the conversation.
 */
export type OutItem = {
  tempId: string; personId: string; kind: string; body: string; subject: string | null;
  created_at: string; realId?: string; error?: string;
};

let items: OutItem[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const EMPTY: OutItem[] = [];

export const outbox = {
  add(i: OutItem) { items = [...items, i]; emit(); },
  update(tempId: string, patch: Partial<OutItem>) { items = items.map((x) => (x.tempId === tempId ? { ...x, ...patch } : x)); emit(); },
  remove(tempIds: string[]) { if (!tempIds.length) return; items = items.filter((x) => !tempIds.includes(x.tempId)); emit(); },
};

export function useOutbox(personId: string | undefined) {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => subs.delete(f); },
    () => items,
    () => EMPTY,
  ).filter((x) => x.personId === personId);
}
