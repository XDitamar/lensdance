# Grand Prix second round and second photographer: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Competitions can switch on "Grand Prix" (class choice, paid second round) and "second photographer" (own price list) on `/register`, shown everywhere Alina reads sign-ups.

**Architecture:** Prices and rates in `src/config/pricing.js`. One pure module turns the form's choices into a sanitised order and its total and deposit; the form, the stored record and the tests all use it. New registration fields are optional and written only when a switched-on feature is used.

**Tech Stack:** CRA React 18, Firestore, Vercel `api/`, Jest.

**Spec:** the brief of 2026-12-01 (its rules are copied into Global Constraints).

## Global Constraints

- A competition with both switches off produces the same form and the same stored record as today.
- Package ids `photos`, `video`, `short`, `extended`, `obstacle`, `priority` stay. One new id: `short_extended`.
- Numbers only in `src/config/pricing.js`; wording only in the four locales (Hebrew is the source, key parity).
- Deposit = `Math.round(total * DEPOSIT_RATE)`; balance = total - deposit.
- Do not touch the free-text `classEntry` field or break the entry-number parsing.
- No push, no deploy. No change to `firestore.rules` is needed (`registrations` create does not restrict fields; the admin already may write `competitions`).

## Answers (2026-12-01)

- Never run `git push` or any deploy. Pushing is done by hand by Itamar.
- Hebrew class labels, verbatim: `גראנד פרי ילדים 85 ס״מ (עד גיל 12)`, `גראנד פרי ילדים 1.00 מ׳ (עד גיל 14)`, `גראנד פרי נוער 1.15 מ׳ (עד גיל 18)`, `גראנד פרי צ׳לנג׳ 1.25 מ׳`. No added bidi marks.
- ILS amounts are final. The abroad amounts are NOT written to config until approved at the end of Task 1.
- Each default is one config constant: `SECOND_SHOOTER_MODE = "replace"` (awaiting Alina), `SECOND_SHOOTER_PRIORITY = "regular"`, `SECOND_SHOOTER_SCOPE = "order"` (`"day"` also works), `SECOND_ROUND_KIND` (video surcharge covers `short` and `obstacle`).
- Short video length (15 vs 25 seconds): change no existing wording; open question for Alina in the final report.

## Data model

`competitions/{id}`, new, default off (absent = off): `grandPrix: boolean`, `secondShooter: boolean`.

`registrations/{id}`, all new and optional:

| Field | When written | Value |
|---|---|---|
| `grandPrixClass` | one day, Grand Prix chosen | `gp85` `gp100` `gp115` `gp125` |
| `secondRound` | one day, ticked | `true` |
| `dayPackages[i].packageId` | several days, a feature competition | package id |
| `dayPackages[i].grandPrixClass`, `.secondRound` | several days, chosen for that day | as above |
| `secondShooter` | box ticked | `{ priceList: "IL", currency: "ILS", mode: "replace", packageIds: [...] }` |
| `totalAmount`, `depositAmount`, `currency` | a feature competition | numbers and `"ILS"` |

Not `deposit`: old records already use it for free text the rider typed. Absent means "not chosen"; nothing is written as `false` or `null`. Totals are what the rider's browser showed, not verified by a server (the same trust as the package choice today).

## Money

Per day: `package price + (second round ? surcharge : 0)`. Order: sum of days + priority (once). Priority stays as today: `round(entryPerson * PRIORITY_RATE)` (IL 30), also with a second photographer.

- Solo surcharge by kind: photo (`photos`, `extended`) 15; video (`video`, `short`, `obstacle`) 25.
- Second photographer surcharge: photo 40; video (`video`, `short_extended`) 30.
- `SECOND_SHOOTER_MODE = "replace"`. `"add"`: the day costs the regular price of the same item (for `short_extended`: `short` + `extended`) plus the second-photographer price, and both surcharges.

IL examples: extended + second round = 115, deposit 46. Video + second round + priority = 205, deposit 82. Second photographer, two days (photos + second round, long video) + priority = 170 + 310 + 30 = 510, deposit 204.

## Price table (to approve before Task 1)

Each amount = ILS amount × (that set's price / IL price of the matching existing package), to the nearest 5.

| Matching package (ratio source) | INTL | EU | UK |
|---|---|---|---|
| `entryPerson` (60 ILS) | 1.083 | 1.000 | 0.917 |
| `extendedEntry` (100 ILS) | 1.300 | 1.200 | 1.100 |
| `videoPackage` (150 ILS) | 1.467 | 1.333 | 1.200 |

| Item | ratio source | ILS | USD (INTL) | EUR | GBP |
|---|---|---|---|---|---|
| 2nd photographer: photos | entryPerson | 130 | 140 | 130 | 120 |
| 2nd photographer: extended photos | extendedEntry | 210 | 275 | 250 | 230 |
| 2nd photographer: short video + extended photos | extendedEntry | 370 | 480 | 445 | 405 |
| 2nd photographer: long video | videoPackage | 310 | 455 | 415 | 370 |
| 2nd round, solo: photo | entryPerson | 15 | 15 | 15 | 15 |
| 2nd round, solo: video | videoPackage | 25 | 35 | 35 | 30 |
| 2nd round, 2nd photographer: photo | entryPerson | 40 | 45 | 40 | 35 |
| 2nd round, 2nd photographer: video | videoPackage | 30 | 45 | 40 | 35 |

`short_extended` has no single matching package. The summed ratio (short + extended) gives INTL 450, EUR 420, GBP 380, which makes it cheaper than the long video (455) in USD. The extended ratio keeps the ILS order in every currency, so it is the proposal.

## Form (`/register`)

Order: competition, days, rider, horse, class box, **Grand Prix** (one block per chosen day), deposit hint, **second photographer checkbox**, packages, priority, **summary (total, deposit, balance)**, then as today.

- Grand Prix block: checkbox "Grand Prix" → four class radios → "add the second round" with the price for that day's package ("choose a package to see the price" until one is chosen; the line's height is reserved).
- Second photographer: once per sign-up, all days. Ticking swaps the list to the four items; a choice that exists in both lists stays, others are cleared.
- Changing competition clears all new choices. A switch the competition does not have is ignored whatever the state holds.
- A day with Grand Prix ticked and no class is a validation error.
- The summary and the stored totals exist only for feature competitions. With a gift code attached it says the total is before the gift.

## Output

- Admin list: per-day tags (package, class, second round), a second-photographer tag, total and deposit. Second-photographer package names, not the regular ones.
- `/my-competitions`: class, second round, second photographer, total, deposit.
- Roster `.xlsx`: class column shows `<Grand Prix class> · <classEntry>`; columns "second round" and "second photographer" are added only when a row needs them; caption adds their counts. Hebrew class labels are copied into `api/_lib/roster.js`, with a drift test against `he.json`.
- Entry number: parser unchanged, plus one rule for Grand Prix rows only: a `classEntry` that is just digits is the entry number.
- Also fixes: the roster prints raw `extended` / `obstacle` today (missing labels).
- Telegram sign-up alert: new optional fields `grandPrix: string[]`, `secondShooter: boolean`, `total: string` (the existing package list truncates at 40 characters).

## Review Focus

1. Untick Grand Prix, day, or second photographer after ticking second round: nothing stale is stored or priced.
2. Admin switches a feature off while a rider's form is open: the stored record follows the competition as loaded; no crash.
3. Old registrations (no new fields, `deposit` text, `dayPackages` without ids) render and export as before.
4. Two days with different choices: each roster sheet shows its own day's class and second round.
5. A visitor outside Israel: every new amount is in their set's currency, never mixed.

## Tasks (one commit each)

### Task 1: prices and the order function
**Files:** Modify `src/config/pricing.js`, `src/hooks/useGeoPrice.js` (priority amount from the shared function); create `src/config/grandPrix.js`, `src/lib/signupOrder.js`, `src/lib/signupOrder.test.js`.
**Produces:**
- config: `SECOND_SHOOTER_MODE`, `SECOND_SHOOTER_SCOPE`, `SECOND_SHOOTER_PRIORITY`, `SECOND_SHOOTER_PACKAGE_IDS`, `SECOND_ROUND_KIND`, `SECOND_SHOOTER_PRICES`, `SECOND_ROUND_PRICES` (IL only until approval), `GRAND_PRIX_CLASSES`.
- `featuresFor(competition, setName) -> { grandPrix, secondRound, secondShooter }`; an add-on without prices in that set is not offered.
- `priorityAmount(setName, withSecondShooter, rule?) -> number`.
- `buildOrder({ days, choices, secondShooter, priority, features, setName, rules? }) -> { items: [{ day, packageId, grandPrixClass, secondRound, secondShooter, amount }], priority, priorityAmount, featured, priceSet, currency, mode, total, deposit, balance, missingClass: [day] }` with `choices[day] = { packageId, grandPrix, grandPrixClass, secondRound, secondShooter }`.
- `registrationFields(order) -> { fields, dayExtras }`: both empty when not featured.
- [ ] Tests first (listed in the test file's names), run, fail, implement, pass.
- [ ] Run: `CI=true npm test -- --watchAll=false`. Expected: all suites pass.
- [ ] Commit, then show the abroad table in plain text and WAIT.

### Task 2: competition switches
**Files:** `src/lib/competitions.js` (`createCompetition` takes both booleans; `updateCompetition(id, flags)`), `src/components/AdminCompetitionsPanel.jsx` (two checkboxes on create and on each row), locales.
- [ ] Component test: toggling a row calls `updateCompetition` with that flag only.

### Task 3: the form
**Files:** `src/pages/CompetitionPage.jsx`; create `src/components/GrandPrixFields.jsx`, `src/components/SignupSummary.jsx`; locales.
- [ ] Test: features off submits exactly today's keys; stale-value cases submit nothing extra. Screenshot at 390px, RTL, four languages, nothing under the floating buttons.

### Task 4: admin list and my competitions
**Files:** create `src/lib/signupDetails.js` (+ test) `signupDetails(reg) -> { days, secondShooter, total, deposit, currency }`; modify `AdminRegistrationsPage.jsx`, `MyCompetitionsPage.jsx`; locales.

### Task 5: roster
**Files:** `api/_lib/roster.js`, `api/_lib/rosterData.js`; create `src/lib/roster.test.js` (old records produce the same columns; entry numbers; Grand Prix rows; drift of labels).

### Task 6: sign-up alert
**Files:** `src/lib/notify.js`, `api/notify-registration.js`; test that a request without the new fields builds today's message.

### Task 7: docs and checks
- [ ] `CLAUDE.md`; `node scripts/check-locales.js`; `CI=true npm test -- --watchAll=false`; `cd functions && npm test`; `CI=true npm run build`.
