# Prize Wheel Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (one session, small commits). Steps use checkbox syntax.

**Goal:** Win popup that delivers the prize, a wheel on the home page, spin credits (referral + admin grants), without weakening any existing redemption rule.

**Architecture:** Credits are one document per spin in `users/{uid}/spinCredits/{creditId}`, written only by Cloud Functions. Spending a credit writes a prize at `users/{uid}/prizes/{creditId}` (same 20-char alphanumeric id), so `redeemPrize` and `savePrizeExtra` work unchanged. Referral grants are made by an admin-only callable that the admin page calls right after marking a deposit paid. There are no Firestore triggers (cost guard in `functions/index.js`).

**Tech Stack:** Firebase Functions v2 callables, Firestore rules, React 18 (CRA), i18next (he/en/ru/ar).

**Spec:** the task brief of 2026-11-23 and `CLAUDE.md` (prize wheel section).

## Global Constraints

- Clients may only READ `users/{uid}/prizes` and `users/{uid}/spinCredits`; only functions write them.
- Wheel closes 31.12.2026 (`PRIZE_WHEEL_UNTIL`), enforced server-side; a spin (order or credit) is refused after it. A credit's own validity must not outlive that date unless the date is moved (see question G).
- A prize is valid for `PRIZE_VALIDITY_DAYS = 100` days from the day it is WON; `validUntil` stays a `YYYY-MM-DD` Israel-day string, so `isExpired` is unchanged and old prizes keep what they were stored with.
- Prizes table single source `api/_prizes.js`; `src/lib/prizeRules.js` is a parity-tested copy of `functions/lib/wheel.js`.
- Locale key parity: `node scripts/check-locales.js`. Hebrew is the source text. No percentages in new user-facing copy.
- New data means `firestore.rules` + cases in `scripts/firestore-rules.test.js`; function logic tests in `functions/test`.
- Never push, never force push. Stage files by name. Small commits.

## The credit-spin design (the part to review)

1. **Ids.** Credit id = `CR` + 18 alphanumerics (referral: `CR` + first 18 hex of sha1(`ref:` + friendUid), so one credit per friend is enforced by the id itself and a retry cannot double grant; admin: random). The prize written for it has the SAME id, so `isOrderId` still accepts it everywhere.
2. **Prize fields for a credit spin.** `orderId` = the *source order* (the customer's most recent registration at grant time, stored on the credit as `sourceOrderId`); `issuedAt` = that order's `submittedAt`; plus `creditId`. Result: "never on the order it was won on" and "only a later order" behave exactly as today, relative to that order.
3. **Two places key off `prize.orderId` today and must change**, or a credit prize would collide with the order prize of the same source order:
   - `orderStates()` in `src/lib/rewards.js` pairs prizes to orders by `orderId`: it must ignore prizes that have `creditId`, otherwise the source order would look already spun.
   - `checkPrize` in `functions/lib/wheel.js` (and its copy `src/lib/prizeRules.js`) decides "earliest capped prize" by `orderId`: change the tie-break and the equality to the prize's document id (new field `docId`, written on every new prize; old documents fall back to `orderId`). Add parity and handler tests for two capped prizes with the same `orderId`.
4. **Spin by credit** = `spin({ creditId })`, in one transaction: if the prize doc exists, return it (no reroll). Otherwise the credit must exist, be unused, not expired, and the wheel open; draw; `tx.create(prize)`; `tx.update(credit, { usedAt, prizeId })`. The client sends an explicit `creditId`, so a retry can never spend a second credit.
5. **Referral code.** `getReferralCode` (customer callable) lazily creates `users/{uid}/referral/me = { code }` and `referralCodes/{code} = { uid }`. `referralCodes` is not readable by clients (rules deny). A customer needs at least one registration to get a code (so there is a source order).
6. **Referral grant.** `grantReferral({ orderId })`, admin only, called by the admin page right after it marks a deposit paid. Server checks, all from the database and none from the client: the order exists, is `depositPaid`, has `referredBy`; the code resolves to a referrer; referrer uid, email and normalized phone digits (from the free-text `contact`) all differ from the friend's; the friend has no earlier registration; the referrer has fewer than the cap of referral credits; the credit id (from the friend's uid) does not exist. Un-marking a deposit never revokes a credit (see question E).
7. **Admin grant.** `grantSpins({ uid, count, note })`: admin only, 1 to 10, note required (max 200 chars), writes `count` credit docs sharing a `grantId`, each with `grantedBy`, `note`, `createdAt`: that is the audit trail.

## Validity design (requirement 6)

- `PRIZE_VALIDITY_DAYS = 100` lives in `api/_prizes.js` and is copied to `src/config/prizes.js` and `functions/prizes.js` by `scripts/sync-prizes.js`; `src/config/prizes.test.js` fails on drift.
- `prizeValidUntil(now) -> "YYYY-MM-DD"` in `functions/lib/wheel.js`: take the Israel calendar day of the moment of the win (`israelDay(now)`, NOT the order's date), add 100 days by calendar arithmetic (UTC date maths on y/m/d, so a clock change cannot shift it). Because `isExpired` is `israelDay(now) > validUntil`, the prize is usable through the whole 100th day, which is the "end of the 100th day".
- The spin writes it for order spins and credit spins alike. `PRIZE_VALID_UNTIL` ("2027-06-30"), its export in `features.js`, and its uses in `PrizePage.jsx` (3), `PrizeTermsPage.jsx`, `functions/handlers.js` and the locale texts are removed. Display uses the stored `validUntil` (for the test spin: today + 100 days).
- Nothing already stored is rewritten.

## Waiting-wheel popup design (requirement 5)

- `src/components/WheelWaitingPopup.jsx`, mounted once in `App.js`. It is wired from the signed-in `AuthContext` user: ONE read after sign-in (`fetchWheelOrders` + `fetchRewards` + `fetchCredits`, the same helpers as `/prize`), cached in a module variable for the session; no listener, no refetch on route changes.
- Spin available = a spinnable order (`orderStates`) or an unused, unexpired credit. Link: `/prize?order=<id>` when exactly one order and no credit, else `/prize`.
- Not shown on `/prize`, `/admin*`, `/login`, `/signup`, `/register` flow, the maintenance screen, or while the win popup is open (route check, plus a tiny shared flag `winOpen`).
- Memory: `localStorage` key `ld.wheelWaiting` holding a fingerprint of the available spins (sorted ids joined); wrapped in try/catch both ways; if storage throws, fall back to a per-visit in-memory flag. Shown once per visit (`sessionStorage`/memory), and again only when the fingerprint contains an id not seen before.
- Markup reuses `.prize-modal` / `.prize-modal-card`: `role="dialog"`, `aria-modal`, `aria-labelledby`, focus moves to the primary button, Escape and backdrop close, focus returns on close; bottom-safe spacing so the floating accessibility / WhatsApp / translate buttons do not overlap on phones.

## Review Focus

- Source order spun twice: a credit prize must not make the source order look spun (Task 3 test on `orderStates`).
- Two capped prizes with one `orderId`: the earliest-only rule must still pick exactly one (Task 3).
- Retry / double click on a credit spin returns the same prize and spends one credit (Task 4).
- Self-referral by uid, by email, by phone digits; friend with an earlier registration; same friend twice; cap reached (Task 5).
- Admin grant by a non-admin, count 0 / 11 / "3" (string), empty note (Task 4).
- Wheel closed (after 31.12.2026): a credit cannot be spent, a grant can still be made (Task 4).
- Home page teaser for a signed-out visitor: no spin button, only log in / register (Task 8).
- Validity: win today gives exactly +100 days; a win at 23:59 and at 00:01 Israel time land on different days; a win across the October clock change; an old prize with `2027-06-30` stays as stored; an expired prize cannot be redeemed (Task 10).
- Waiting popup: storage that throws, a dismissed popup that must come back only for a NEW spin, never over the win popup, never on the excluded routes (Task 11).

---

### Task 1: Win popup delivers the prize; remove the permanent card and list

**Files:** Modify `src/pages/PrizePage.jsx` (remove `.prize-result` card and the gifts list; keep `showWin` popup), `src/pages/prize.css`, `src/pages/MePage.jsx` (+ css), locales ×4.
**Interfaces:** Produces `MyGifts` (small component, `src/components/MyGifts.jsx`, `{ uid }`) listing the customer's own prizes read-only (name, code, valid until, redeemed or not) from `fetchRewards`.

- [ ] Popup keeps prize name, code, validity and a "your gift is also saved in My gifts" line (copy depends on question A).
- [ ] Test: `src/lib/rewards.test.js` unchanged data contract; Playwright check at 375 that popup is complete and no card remains under the wheel.
- [ ] Admin side unchanged (`PrizeAdminPanel`, `redeemPrize`).
- [ ] Commit.

### Task 2: Extract the wheel into a component

**Files:** Create `src/components/PrizeWheel.jsx` + `PrizeWheel.css` (the SVG wheel, spin animation, slice focus/peek, `onResult`); Modify `PrizePage.jsx` to use it.
**Interfaces:** `PrizeWheel({ spin: () => Promise<result>, disabled, onWon })` (the page owns eligibility and the server call; the component owns animation only).

- [ ] Move without behaviour change; manual regression at 375 and 1280 (spin, popup, keyboard).
- [ ] Commit.

### Task 3: Credits in the rules module and the display copy

**Files:** Modify `functions/lib/wheel.js`, `src/lib/prizeRules.js`, `src/lib/rewards.js` (`orderStates`), `functions/test/wheel.test.js`, `src/lib/rewards.test.js`, parity test.
**Interfaces:** `checkPrize` compares by `docId`; new `checkSpinCredit({ credit, now }) -> reason|null` (`credit-not-found`, `credit-used`, `credit-expired`, `wheel-ended`).

- [ ] Write the failing tests first (same-`orderId` capped pair; `orderStates` ignoring `creditId` prizes; credit reasons), then implement.
- [ ] Commit.

### Task 4: `spin({creditId})` and `grantSpins`

**Files:** Modify `functions/handlers.js`, `functions/index.js`, `functions/test/handlers.test.js`, `firestore.rules` (`users/{uid}/spinCredits/{id}`: read owner/admin, write false), `scripts/firestore-rules.test.js`; `src/lib/functions.js`, `src/lib/rewards.js` (`requestSpin({creditId})`, `fetchCredits(uid)`, `grantSpins`).
**Interfaces:** `spin({ orderId } | { creditId } | { test: true })`; `grantSpins({ uid, count, note }) -> { ok, granted }`.

- [ ] Tests for every Review Focus bullet listed for this task, then implement. Add `grantSpins` and the credit `spin` cases to `functions/e2e/wheel-api.js`.
- [ ] Commit.

### Task 5: Referral server

**Files:** Modify `functions/handlers.js`, `functions/index.js`, tests, rules (`users/{uid}/referral/{doc}` read owner; `referralCodes` explicit deny), rules tests.
**Interfaces:** `getReferralCode() -> { code }`; `grantReferral({ orderId }) -> { ok, granted: boolean, reason? }` (admin only, idempotent).

- [ ] Tests for self-referral (uid, email, phone digits), earlier registration, repeat friend, cap, unpaid order, non-admin caller; then implement.
- [ ] Commit.

### Task 6: Referral client (share, sign-up field, admin hook)

**Files:** Create `src/components/ReferralShare.jsx` (code, Copy, WhatsApp share; on `/prize` and `/me`), `src/components/ReferralApply.jsx` (same style as `PrizeCodeApply`); Modify `CompetitionPage.jsx` (`?ref=` kept in sessionStorage; `referredBy` written only when present), `AdminRegistrationsPage.jsx` (after a successful mark-paid, call `grantReferral` best-effort and show one line when a spin was granted), locales.

- [ ] Registration regression: the submit, duplicate guard, multi-day, priority behave as before (same Playwright script as the code-entry task, against the emulators).
- [ ] Commit.

### Task 7: Admin "give spins" control

**Files:** Modify `src/components/PrizeAdminPanel.jsx`; locales.

- [ ] Shows unused credits, a count picker (1 to 10), a required note, one confirmation step ("לתת N סיבובים ל-NAME?"), and a history list (date, number, reason, note, used or not). Hebrew, no jargon.
- [ ] Commit.

### Task 8: Home page wheel

**Files:** Modify `src/pages/HomePage.jsx` (+ css); uses `PrizeWheel`, lazy-loaded.

- [ ] A "סובבו וזכו במתנה" band that opens the wheel in a modal. Signed in with an unspun order or unused credit: the spin button (server decides). Signed in with neither: a link to `/register`. Signed out: log in / register. Modal sits above the floating buttons; checked at 375.
- [ ] Commit.

### Task 9: Rules page, docs, verification

**Files:** Modify `src/pages/PrizeTermsPage.jsx`, locales, `CLAUDE.md`.

- [ ] `/prize-terms`: how a spin credit is earned (a friend's paid first order), the cap, admin grants, same end date.
- [ ] Emulator run with `REACT_APP_USE_EMULATORS=1`: spin by order, spin by credit, referral grant on paid deposit, self-referral rejected, double grant rejected, admin grant, popup at 375.
- [ ] `cd functions && npm test`, `node scripts/firestore-rules.test.js`, parity tests, `node scripts/check-locales.js`, `CI=true npm run build`.
- [ ] Deploy list for Itamar: `firebase deploy --only functions` and `firebase deploy --only firestore:rules` (together), then he pushes.

### Task 10: Prize validity = 100 days (do this BEFORE Task 4, so every new prize gets it)

**Files:** Modify `api/_prizes.js` (`PRIZE_VALIDITY_DAYS`, drop `PRIZE_VALID_UNTIL`), `scripts/sync-prizes.js`, `src/config/prizes.js`, `functions/prizes.js`, `src/config/features.js`, `functions/lib/wheel.js` (`prizeValidUntil`), `functions/handlers.js`, `src/pages/PrizePage.jsx`, `src/pages/PrizeTermsPage.jsx`, locales ×4, `functions/test/wheel.test.js`, `src/config/prizes.test.js`.
**Interfaces:** `prizeValidUntil(now: Date) -> "YYYY-MM-DD"`.

- [ ] Failing tests first: win 2026-11-23 gives `2027-03-03`; a win at 23:59 and 00:01 Israel time (UTC+2 and UTC+3 cases); a win on 2026-10-24 (clock change on 25 Oct) gives `2027-02-01`; a prize with `validUntil` yesterday cannot be redeemed (`expired`); a prize stored with `2027-06-30` still passes `isExpired` on the stored value; parity test covers `PRIZE_VALIDITY_DAYS` in all three files.
- [ ] Implement; wording "valid for 100 days from the day you won" plus the real date on the card, popup, `/prize-terms` small print and `/me` gifts (copy for email only if question A picks email).
- [ ] Commit, and flag as a TERMS CHANGE FOR LEGAL REVIEW in the final summary.

### Task 11: "The wheel is waiting" popup

**Files:** Create `src/components/WheelWaitingPopup.jsx`, `src/lib/wheelWaiting.js` (pure: `availableSpins`, `fingerprint`, `shouldShow`, safe storage helpers) with `src/lib/wheelWaiting.test.js`; Modify `src/App.js`, `src/pages/prize.css` (shared modal rules), locales ×4.
**Interfaces:** `shouldShow({ pathname, available, fingerprint, seen, shownThisVisit, winOpen }) -> boolean`.

- [ ] Unit tests for every Review Focus bullet of requirement 5 (excluded routes, new-spin-only reappearance, throwing storage, win popup open, nothing available), then implement.
- [ ] Playwright at 375 and 1280 (light, dark, RTL) against the emulators: appears once, dismissal remembered, reappears after a new credit is granted, never on `/prize`, no overlap with floating buttons.
- [ ] Commit.
