// src/lib/winOpen.js
//
// Is the "you won" popup open right now? One tiny shared flag, so the "the wheel
// is waiting" popup never appears on top of it. (React context would be heavier
// than the problem: a boolean and its listeners.)

import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set();

export function setWinOpen(value) {
  if (open === value) return;
  open = value;
  listeners.forEach((l) => l());
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

/** React hook: true while a win popup is open. */
export const useWinOpen = () => useSyncExternalStore(subscribe, () => open, () => false);
