// src/lib/useModalFocus.js
//
// What every popup of the wheel needs and nobody should write twice:
//   - focus moves into the dialog when it opens, and back to where it was when it closes
//   - Escape closes it, but only the TOPMOST one (the win popup can open over the
//     home page wheel: one Escape must not close both)
//   - Tab stays inside it
//
// `ref` is the dialog's element; `onClose` closes it. `initial` optionally names
// the element to focus first (a selector inside the dialog).

import { useEffect, useRef } from "react";

const stack = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useModalFocus(ref, onClose, initial) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement;
    const me = {};
    stack.push(me);

    const first = (initial && el?.querySelector(initial)) || el?.querySelector(FOCUSABLE);
    if (first) first.focus();

    const onKey = (e) => {
      if (stack[stack.length - 1] !== me) return; // not the topmost dialog
      if (e.key === "Escape") { closeRef.current(); return; }
      if (e.key !== "Tab" || !el) return;
      const nodes = [...el.querySelectorAll(FOCUSABLE)];
      if (!nodes.length) return;
      const a = nodes[0];
      const z = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = stack.indexOf(me);
      if (i >= 0) stack.splice(i, 1);
      if (before && typeof before.focus === "function" && document.contains(before)) before.focus();
    };
  }, [ref, initial]);
}
