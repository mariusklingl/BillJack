import { useSyncExternalStore } from 'react';

export type ToastTone = 'positive' | 'info' | 'critical';

export type ToastInput = {
  tone?: ToastTone;
  /** Object + result as a participle, with a full stop: "RE-2044 zugeordnet." */
  title: string;
  /** One line: the consequence, or the one encouraging sentence. */
  description?: string;
  /** Set = "Rückgängig" with ⌘Z (newest toast only). Only for actions the user can undo anyway. */
  onUndo?: () => void;
  /** Another action ("Erneut versuchen"), below the text. */
  action?: { label: string; onClick: () => void };
  /** Milliseconds. Default: 5 s, with undo 8 s, errors stay until closed. */
  duration?: number;
};

export type ToastEntry = ToastInput & { id: number; tone: ToastTone; duration: number };

/** An error stays until closed: a day is as good as forever for a timer. */
export const STAY_MS = 86_400_000;
const MAX_VISIBLE = 3;

let entries: readonly ToastEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Shows a toast and returns its id. At most three are visible; the oldest goes first. */
export function toast(input: ToastInput): number {
  const tone = input.tone ?? 'positive';
  const duration = input.duration ?? (tone === 'critical' ? STAY_MS : input.onUndo ? 8000 : 5000);
  const entry: ToastEntry = { ...input, id: nextId, tone, duration };
  nextId += 1;
  entries = [...entries, entry].slice(-MAX_VISIBLE);
  emit();
  return entry.id;
}

export function dismissToast(id: number): void {
  entries = entries.filter((entry) => entry.id !== id);
  emit();
}

/** For tests: removes every toast. */
export function clearToasts(): void {
  entries = [];
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useToasts(): readonly ToastEntry[] {
  return useSyncExternalStore(
    subscribe,
    () => entries,
    () => entries,
  );
}
