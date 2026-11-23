// src/lib/referral.js
//
// The referral code on the sign-up form. A customer shares a link
// /register?ref=FR-XXXXXX; the friend may sign up straight away or only after
// logging in, so the code is remembered (localStorage, which can throw) until
// they register.
//
// IT IS ONLY A HINT. The code is written on the registration as `referredBy`,
// and nothing trusts it: the `grantReferral` Cloud Function re-checks everything
// (who owns the code, that it is not the friend's own, that the friend is new,
// that the deposit is paid, the cap) when the admin marks the deposit paid.

const KEY = "ld.ref";

/** What was typed or taken from a link -> "FR-XXXXXX", or null. Same shape as the server's normaliseReferralCode. */
export function normaliseReferral(raw) {
  if (typeof raw !== "string" || raw.length > 40) return null;
  const sq = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = sq.length === 8 && sq.startsWith("FR") ? sq.slice(2) : sq;
  return /^[A-HJ-NP-Z2-9]{6}$/.test(body) ? `FR-${body}` : null;
}

/** The ?ref= of a URL's query string, normalised, or null. */
export function refFromSearch(search) {
  try {
    return normaliseReferral(new URLSearchParams(search || "").get("ref") || "");
  } catch {
    return null;
  }
}

let memory = null;

/** Remember a code from the address bar (call on any page load). Does nothing for a missing or malformed one. */
export function captureRef(search) {
  const code = refFromSearch(search);
  if (!code) return null;
  memory = code;
  try { window.localStorage.setItem(KEY, code); } catch { /* memory keeps it for this visit */ }
  return code;
}

/** The remembered code, or null. */
export function readRef() {
  try {
    const v = normaliseReferral(window.localStorage.getItem(KEY) || "");
    if (v) return v;
  } catch { /* fall through */ }
  return memory;
}

/** Forget it (after a registration was filed with it). */
export function clearRef() {
  memory = null;
  try { window.localStorage.removeItem(KEY); } catch { /* nothing to do */ }
}
