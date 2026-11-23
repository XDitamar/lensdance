// src/lib/wheelWaiting.js
//
// When to show the "the wheel is waiting" popup, as pure functions so the rules
// can be tested. The popup must not be annoying:
//   - only for a signed-in customer with a spin available while the wheel is open;
//   - once per visit (a visit = one browser tab session);
//   - a dismissal is remembered (localStorage, which can throw: private windows,
//     blocked site data) and the popup comes back ONLY when a NEW spin appears;
//   - never on the wheel page, the admin pages, the login / sign-up screens, the
//     register flow, or on top of the win popup.
// (The maintenance screen never renders the popup at all: it is mounted inside
// MaintenanceGate.)

const STORE_KEY = "ld.wheelWaiting";

/** Paths where the popup is never shown. */
const EXCLUDED = [
  /^\/prize(\/|$|-)/,          // /prize and /prize-terms
  /^\/admin(\/|$)/,
  /^\/(login|signup|sms-login|forgot-password|reset-password)(\/|$)/,
  /^\/register(\/|$)/,
];
export const isExcludedPath = (pathname) => EXCLUDED.some((re) => re.test(pathname || ""));

/** The ids named in a fingerprint ("o:A,c:B" -> ["o:A", "c:B"]). */
const idsOf = (fingerprint) => (fingerprint ? fingerprint.split(",").filter(Boolean) : []);

/** True when `fingerprint` holds at least one spin that `seenFingerprint` did not. */
export const hasNewSpin = (fingerprint, seenFingerprint) => {
  const seen = new Set(idsOf(seenFingerprint));
  return idsOf(fingerprint).some((id) => !seen.has(id));
};

/**
 * @param {{ pathname: string, signedIn: boolean, wheelOpen: boolean, total: number,
 *           fingerprint: string, seen: string, shownThisVisit: boolean, winOpen: boolean }} s
 */
export function shouldShow({ pathname, signedIn, wheelOpen, total, fingerprint, seen, shownThisVisit, winOpen }) {
  if (!signedIn || !wheelOpen || !(total > 0)) return false;
  if (winOpen || shownThisVisit) return false;
  if (isExcludedPath(pathname)) return false;
  return hasNewSpin(fingerprint, seen);
}

/* ── storage that is allowed to fail ────────────────────────────────────── */

const memory = { seen: "", shown: false };

/** What the customer has already been told about ("" when nothing, or when storage is unavailable). */
export function readSeen() {
  try {
    const v = window.localStorage.getItem(STORE_KEY);
    if (typeof v === "string") return v;
  } catch { /* blocked: fall through to memory */ }
  return memory.seen;
}

export function writeSeen(fingerprint) {
  memory.seen = fingerprint;
  try { window.localStorage.setItem(STORE_KEY, fingerprint); } catch { /* memory keeps it for this visit */ }
}

/** Was the popup already shown in this tab's session? */
export function readShownThisVisit() {
  try {
    if (window.sessionStorage.getItem(`${STORE_KEY}.shown`) === "1") return true;
  } catch { /* fall through */ }
  return memory.shown;
}

export function writeShownThisVisit() {
  memory.shown = true;
  try { window.sessionStorage.setItem(`${STORE_KEY}.shown`, "1"); } catch { /* memory keeps it */ }
}

/** Test helper: forget everything held in memory. */
export function _resetMemory() {
  memory.seen = "";
  memory.shown = false;
}
