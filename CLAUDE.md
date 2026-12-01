# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

LensDance is a website for an equestrian/horse-riding photographer. Clients sign in to view and download their photos; an admin uploads media and manages competition registrations. Stack: Create React App (React 18, JavaScript, no TypeScript in app code) + Firebase (Auth, Firestore, Storage) + Vercel serverless functions in `api/`.

## Commands

- `npm start` — run the CRA dev server at http://localhost:3000. **On this
  machine it can fail** with `options.allowedHosts[0] should be a non-empty
  string`: the `"proxy"` line in `package.json` makes CRA require a private LAN
  address for its host check, and none is detected. The clean fix is to remove
  `"proxy"` and put the same forwarding in `src/setupProxy.js`
  (`http-proxy-middleware`, `/api` to `http://127.0.0.1:3001`), which does not
  trigger that check. Not done yet; do not "fix" it with
  `DANGEROUSLY_DISABLE_HOST_CHECK`.
- `npm run build` — production build to `build/`
- `npm test` — Jest/react-scripts test runner (watch mode); run a single file with `npm test -- src/App.test.js`. Jest 27 ignores package `exports`, so the `jest.moduleNameMapper` block in `package.json` points it at react-router's builds
- `npm run vercel-dev` — run with Vercel serverless functions (`api/`) locally

Node 22.x is required (`engines` in package.json). Deployment is Vercel (`vercel.json`): CRA build, SPA rewrite of all non-`/api/` routes to `index.html`, long cache headers on `/api/image` and `/static/`.

## Test Accounts

- Client (simulated customer): `test@gmail.com` / password `test@gmail.com`
- Admin: `lensdance29@gmail.com` / password `[REMOVED - check environment variables]`

## Architecture

### Frontend (`src/`)

- Routing in `src/App.js` (react-router v7). Entry `src/index.js` wraps the app in `BrowserRouter` + `AuthProvider` and registers a service worker (`/sw.js`) for image caching.
- Auth: `src/context/AuthContext.jsx` exposes `useAuth()` (`user`, `loading`, `logout`) over Firebase Auth. Firebase client config is hardcoded in `src/firebase.js` (project `lensdance-8d29c`).
- Admin identity is email-based, not role-based: `lensdance29@gmail.com`, via `useIsAdmin()` hook and `REACT_APP_ADMIN_EMAIL` fallbacks in pages. The same email is hardcoded in `firestore.rules` (`isAdmin()`).
- Per-user media: each client's photos live in a Firebase Storage folder named after a sanitized version of their email (`.#$[]` replaced with `_`). `src/lib/downloads.js` (`folderKeysFor`) generates all plausible folder keys so the admin can match download logs to folders.
- `/me` (`MePage.jsx`, largest page) — client's personal gallery: lists their Storage folder, downloads files (single + zip via jszip/file-saver), logs each download to the `downloads` collection.
- `/admin` (`AdminPage.jsx`) — upload/delete media into user folders, view per-user download history. `/admin/registrations` — manage competition sign-ups.
- `/register` (`CompetitionPage.jsx`) — competition registration (terms in `competition.terms`), writes to `registrations`; package IDs (`photos`, `video`, `short`, `extended`, `obstacle`, `short_extended`, plus the `priority` add-on) must stay stable: the admin page, the roster and stored records map them.
- Public gallery: `src/lib/galleryCache.js` caches the Storage `MainGallery` folder session-wide and pre-warms images from the app root. In production, grid images go through `/api/image` for resizing.
- Geo pricing: `src/hooks/useGeoPrice.js` — detects country via ipapi.co (cached in sessionStorage); Israel gets ₪ prices, everyone else USD (`PRICES.IL` / `PRICES.INTL`).
- i18n: i18next (`src/i18n.js`) plus a Google Translate loader and floating translate button. Much of the UI text is Hebrew (RTL).
- Contact/WhatsApp config in `src/config/contact.js`.

### Serverless (`api/`, Vercel functions)

- `api/image.js` — image proxy: fetches a Firebase download URL, resizes with sharp to WebP (`?url=&w=&q=`), heavy CDN caching. Gallery grid performance depends on it.
- `api/media.js` — lists Storage `public/` files with 1-hour signed URLs (firebase-admin).
- `api/admin-sync-auth-users.js` — POST, syncs all Firebase Auth users into the Firestore `users` collection; authorized by `x-admin-email` header matching the admin email.
- `api/send-roster.js` + `api/_lib/roster.js` — the competition roster as an .xlsx (one row per rider per day; written with jszip, no spreadsheet library) sent to Alina's Telegram. Cron (`0 5 * * *`, CRON_SECRET bearer) sends it the day before a competition's `startDate`; the "send me the roster" button on `/admin/registrations` sends it on demand, reading `registrations` with the admin's own ID token (no server credentials needed). The cron needs working firebase-admin credentials; when they fail it sends Alina a "could not build the roster, use the button" message instead of staying silent. Test the cron with `GET /api/send-roster?for=YYYY-MM-DD` and the CRON_SECRET bearer. The workbook has one sheet per day (riders in riding order: entry number, then class; the entry number is parsed best-effort out of the free-text `classEntry` box, which also holds the class, and the raw text is always kept). Shared code is in `api/_lib/rosterData.js`.
- `api/telegram-webhook.js` — Alina's `/sum` (files for competitions not yet finished) and `/sum all` in the Telegram bot. Needs `TELEGRAM_WEBHOOK_SECRET` (16+ chars `A-Za-z0-9_-`) in Vercel, then ONE call to `GET /api/telegram-webhook?setup=1` with the CRON_SECRET bearer, which registers the webhook and the `/` menu. Two locks: Telegram's secret header, and the chat must be in `TELEGRAM_CHAT_ID`. It reads sign-ups through firebase-admin (no signed-in user exists inside Telegram), so it depends on fixing the broken `FIREBASE_*` credentials; until then it answers with a link to the admin-page button. Registering a webhook switches off `getUpdates` for the bot.
- Server-side env vars: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_SERVICE_ACCOUNT`, `ADMIN_EMAIL` (see `.env` / `.env.local`, not committed).

### Firestore collections (rules in `firestore.rules`)

- `users` — profile per Auth user; readable/writable by the owner and the admin.
- `downloads` — download log; any signed-in user can create, only admin reads, never updated/deleted.
- `registrations` — competition sign-ups; create by signed-in users, read by admin only.
- `agreements` — create/read by signed-in users, immutable.
- `mediaGallery` — public read, client writes blocked.
- `settings` — public read, admin write (competition title etc.).
- Default deny for everything else. When adding a collection, update `firestore.rules` — the default rule blocks it.

## Conventions

- Comments and UI strings mix Hebrew and English; keep Hebrew user-facing text as-is unless asked.
- Styling is plain CSS files (`src/style.css`, per-page CSS) — no CSS framework.
- ESLint via CRA defaults (`react-app` config); no separate lint script.

## State of play (handover — October 2026)

### Before anything else

- **There are ~10 local commits that have never been pushed**, plus uncommitted
  edits on top. Several bugs Alina is still reporting are *already fixed in
  those commits* and simply not deployed — multi-day selection on the sign-up
  form, the main gallery missing from the admin list, the registration page
  "shaking". Push and deploy first, then re-test, before debugging anything.
- **`.env` is tracked by git.** It is listed in `.gitignore` but was committed
  before that, so the ignore rule does nothing. It carries Firebase service
  account material. `git rm --cached .env` and rotate anything that has been
  pushed. This has been flagged repeatedly and not yet done.

### Things that are broken in production right now

- `/api/media` returns 500. The `FIREBASE_*` service-account variables on
  Vercel do not work, which is why nothing server-side can write to Firestore.
  Several designs below are shaped around that limitation.
- Password reset emails land in spam: Firebase sends them from
  `noreply@lensdance-8d29c.firebaseapp.com`. The fix is the custom-domain flow
  in Authentication → Templates plus DNS records on lens-dance.com, not code.

### Decisions that are not obvious from the code

- **Storage has no CORS policy.** `<img>` works, `fetch()` does not. That is
  why `/api/file` exists: it proxies a Storage URL server-side so the bytes
  arrive same-origin, which is what lets the gallery build a zip (desktop) or
  a share sheet (phone). Setting CORS on the bucket would make the proxy
  unnecessary; `src/lib/fetchMedia.js` already prefers the direct route.
- **`retention/{uid}` carries three unrelated things** — the 30-day clock,
  the download lock (`unlocked` / `unlockedAlbums`), and prize redemptions
  (`redeemed.<code>` = which order a prize was spent on, and when).
  Not good design, but deliberate: it is the only document with admin-write /
  client-read permissions, and a new collection is denied by default until
  firestore.rules is published by hand in the console.
- **An upload's competition is its folder.** `client/תחרות/photo.jpg`. The path
  is the tag, so listings carry it for free. Admin listing must therefore be
  recursive (it is).
- **The prize wheel is ON** (`PRIZE_WHEEL = true`, `/prize` live, public rules at
  `/prize-terms`) and its server side lives in **Firebase, not Vercel**: Cloud
  Functions 2nd gen in `functions/` (`spin`, `redeemPrize`, `savePrizeExtra`,
  callable, region `europe-west1`, `maxInstances` 5). It needs the Blaze plan.
  - **Data**: `users/{uid}/prizes/{orderId}`, ONE document per order; its
    existence IS "this order has been spun" (no spin counter anywhere). Fields:
    `prizeId, label, tier, code, orderId, issuedAt` (the ORDER's submittedAt),
    `createdAt, validUntil, redeemed` (null or `{at, orderId, by}`), `extra`
    (null, or the team / jackpot details). Nothing about the wheel is stored on
    `users/{uid}` itself (its owner can write it).
  - **Why there is no signature**: `firestore.rules` lets clients only READ
    `users/{uid}/prizes`; only the functions (Admin SDK, built-in credentials)
    write it. A record that cannot be forged needs no checksum, and a customer
    cannot delete an old prize to hide it from the one-capped-prize rule. The
    broken `FIREBASE_*` variables on Vercel no longer matter for the wheel.
  - **Flow**: one spin per ORDER (a registration), no deposit needed to spin. The
    thank-you screen links to `/prize?order=<registrationId>`. `spin` runs in a
    transaction: it returns the stored prize if there is one (retries and double
    clicks cannot reroll), otherwise checks the order (the caller's own, placed
    by 31.12.2026) and draws with `crypto.randomInt(1000)` over the weights.
  - **Redeeming**: only the admin, via `redeemPrize`, on a LATER order of the
    same customer whose deposit is paid, never the order it was won on, not
    expired, not already redeemed, and for the six capped prizes (#6 to #11)
    only the customer's EARLIEST one (a redeemed capped prize still counts).
    `savePrizeExtra` takes the team / jackpot details once, validated again on
    the server. The reasons the admin screen shows (`src/lib/prizeRules.js`) are
    a display copy of `functions/lib/wheel.js`, parity-tested.
  - **Entering a code on the sign-up form** (`PrizeCodeApply`, phone-first): a
    returning customer can attach a prize they already have to a NEW order.
    `checkPrizeCode` (callable) looks up `{ code }` among the CALLER'S OWN
    prizes only (`users/{uid}/prizes`, `code` field) and answers `ok` or a
    reason (`not-found` also covers someone else's code and `TEST`,
    `redeemed`, `expired`, `capped-limit`). The code goes on the registration as
    `prizeCode`, which is a HINT only: it shows a gift tag and a pre-selection
    for Alina, who still redeems through `redeemPrize` once the deposit is paid;
    nothing trusts the field. Prizes with a multi-competition wording (#4 and
    #9) stay single-redemption in the system; Alina handles the extra
    competitions by hand. `checkPrizeCode` is live only after
    `firebase deploy --only functions` (rules are unchanged).
  - **The prizes table has ONE source**, `api/_prizes.js` (weights, labels, end
    dates, the functions region). `node scripts/sync-prizes.js` writes
    `src/config/prizes.js` and `functions/prizes.js`; `src/config/prizes.test.js`
    fails on any drift. Changing weights, the end date or the 100 days means:
    edit `api/_prizes.js`, run the sync, redeploy the functions. Nothing else
    holds those values any more.
  - **To EXTEND the wheel, change ONE constant**: `PRIZE_WHEEL_UNTIL` in
    `api/_prizes.js` (then `node scripts/sync-prizes.js` and
    `firebase deploy --only functions`). It closes spins by order AND by credit
    (credits have no expiry of their own, they end with the wheel), and every
    page reads it from the generated copy. `src/config/features.js` no longer
    has a copy.
  - **Prizes are valid `PRIZE_VALIDITY_DAYS = 100` days from the day they are
    WON** (not a fixed date): `prizeValidUntil(now)` in `functions/lib/wheel.js`
    = the Israel calendar day of the win + 100 calendar days, stored as
    `validUntil` ("YYYY-MM-DD") on the prize; usable through that whole day.
    A prize won just before the wheel closes outlives it (only spinning stops).
    Prizes already stored keep their own `validUntil`; `PRIZE_VALID_UNTIL` is
    retired.
  - **Spin credits**: `users/{uid}/spinCredits/{creditId}`, one document per
    spin, written only by functions (clients read their own). Two sources:
    `referral` (one per paid NEW friend, with NO limit on how many friends a
    customer may bring) and `admin` (`grantSpins`, 1 to 10, note required, who
    and why are on the document, plus a log line).
    `spin({ creditId })` is the same idempotent transaction as an order: the
    prize is written under the CREDIT's id and keeps `orderId` = the credit's
    SOURCE order (the customer's latest order when it was granted), so "never on
    the order it was won on" and "only a later paid order" still behave. Two
    things depend on that: `orderStates()` ignores prizes that have `creditId`
    (else the source order would look spun), and the earliest-capped-prize rule
    compares by DOCUMENT id (`docId`), not `orderId`.
  - **Referral**: `getReferralCode` gives each customer (with at least one
    order) a stable `FR-XXXXXX` (`users/{uid}/referral/me`; `referralCodes/{code}`
    is the server's lookup, closed to browsers). The link is
    `/register?ref=CODE` (remembered through login, `src/lib/referral.js`); the
    sign-up form (`ReferralApply`, new customers only) writes `referredBy` on the
    registration, a HINT only. The credit is granted by the admin-only callable
    `grantReferral({ orderId })`, called by the admin page right after it marks
    a deposit paid (NO Firestore triggers anywhere): the server checks the
    deposit is paid, the code is real, referrer is not the friend (uid, email,
    phone digits), the friend has no earlier registration, one credit per friend
    (the credit id derives from the friend, so retries and un-mark/re-mark never
    double grant). There is deliberately no cap (the owner removed it): a credit
    only follows a NEW friend's paid deposit, so paying new customers are the
    bound. Un-marking a deposit never takes a credit back.
  - **Where the prize is shown**: the win popup (`WinPopup`) and "My gifts" on
    `/me` (`MyGifts`, with the referral block); nothing is listed under the
    wheel on `/prize`. The wheel is `PrizeWheel` (shared by `/prize` and the home
    page band `HomeWheelBand`, which only offers a spin to a signed-in customer
    with one; everyone else gets log in / register: no anonymous prizes).
  - **Wheel labels and Safari** (`src/lib/wheelLabels.js`): every row of a slice
    label is its OWN SVG `<text>`, never a `<tspan>` (Safari reorders bidi text
    across one `<text>` and scrambles Hebrew), and Hebrew / Arabic rows are
    wrapped in U+2067 / U+2069. One row up to 14 characters, else two, split
    between words; font 10 viewBox units. A new or longer prize name must still
    fit: check it in WebKit.
  - **"The wheel is waiting" popup** (`WheelWaitingPopup`, mounted in App.js
    inside `MaintenanceGate`): a signed-in customer with a spin available, once
    per visit, dismissal remembered in localStorage (inside try/catch), back only
    for a NEW spin; never on `/prize*`, `/admin*`, login/sign-up, `/register`, or
    over the win popup. One cached read per session (`src/lib/wheelSources.js`).
    The rules are pure and tested in `src/lib/wheelWaiting.js`.
  - **Test spins**: `/prize?test=1` adds a "test spin" button. `spin` accepts
    `{ test: true }` (the exact value only) from the admin and from emails in
    the `WHEEL_TEST_EMAILS` function parameter (`functions/.env`, see
    `functions/env.example`; unset = admin only). It writes nothing.
  - **Deploy**: `firebase deploy --only functions` and
    `firebase deploy --only firestore:rules` (rules and functions together).
    Vercel needs no environment variable for the wheel.
  - **Local testing needs no Vercel**: `REACT_APP_USE_EMULATORS=1 npm start`
    (development builds only) talks to the Firebase emulators (Auth, Firestore,
    Functions: `firebase emulators:start`; needs Java). Function logic tests:
    `cd functions && npm test`. Rules tests: `scripts/firestore-rules.test.js`.
  - **Odds are intentionally NOT on the wheel page**: no percentages and no
    "rare" wording there. They are in `/prize-terms`, generated from the same
    weights. Legal review of that approach is still outstanding.
- **Grand Prix and two photographers** are per-competition switches
  (`competitions/{id}.grandPrix` / `.secondShooter`, booleans, absent = off,
  flipped on `/admin/registrations`). With both off the form and the stored
  record are exactly as before (`CompetitionPage.test.js` pins the key list).
  - **What "second photographer" means** (Alina): TWO photographers shoot the
    rider from two different angles, a premium version of each package with the
    same contents as the regular one. Code and stored fields keep the name
    `secondShooter`; everything a person reads says two photographers / two
    angles ("שני צלמים (שתי זוויות)" for Alina: admin list, roster, Telegram,
    `/my-competitions`, always per day). It is **chosen for each day
    separately** (scope `day`). Each package's "what's included" is a note
    (`competition.secondShooter.includes.*`) followed by the regular package's
    full list (both lists for `short_extended`): the extra-horse and
    extra-photo prices apply with two photographers too.
  - **Video lengths**: the short video is 25 seconds (locales and the roster's
    `PACKAGE_LABELS`), the single fence 15. (The training session's short clips,
    15 seconds each, are a different product.)
  - **Money has one function**, `src/lib/signupOrder.js` (`buildOrder`): each
    day's package plus its second round, then priority once; deposit =
    `round(total * DEPOSIT_RATE)`. It reads only choices that are valid now, so
    stale form state is never priced or stored. Numbers live only in
    `src/config/pricing.js` (`SECOND_SHOOTER_PRICES`, `SECOND_ROUND_PRICES`,
    per price set). The abroad amounts were scaled by hand from ILS (ratios in
    the comment there): changing an ILS number does not move them. A set with no
    add-on prices is offered no paid add-on.
  - **One-line switches** there: `SECOND_SHOOTER_MODE` (`replace`: own price list
    instead of the regular one, **confirmed by Alina**; `add`: on top), `SECOND_SHOOTER_SCOPE` (`day`, confirmed; `order` = once per sign-up),
    `SECOND_SHOOTER_PRIORITY` (`regular` = priority unchanged, **still to be
    confirmed by Alina**; `secondShooter`), `SECOND_ROUND_KIND` (which
    packages take the photo or video surcharge; remove one to offer it none).
    `signupOrder.test.js` pins the defaults, so a change updates that test too;
    `CompetitionPage.switches.test.js` drives the form with them flipped.
  - **Stored on a registration, all optional**: `grandPrixClass`
    (`gp85|gp100|gp115|gp125`, `src/config/grandPrix.js`) and `secondRound` (on
    the registration for one day, inside `dayPackages[i]` for several, which then
    also carry `packageId` and, for a day with two photographers,
    `secondShooter: true`), `secondShooter` `{priceList, currency, mode,
    packageIds}` (one id per day that has them), `totalAmount`, `depositAmount`, `currency`. Never `false` or
    `null`. Totals are what the browser showed, not verified by a server. The old
    free-text `deposit` field on early records is something else. Read them with
    `src/lib/signupDetails.js`.
  - Class names: Hebrew in `he.json` is the source and is copied into
    `api/_lib/roster.js` (`GRAND_PRIX_LABELS`, drift-tested). The roster adds the
    "second round" / "two photographers" columns only when a row needs them.
    The entry number is read from `classEntry` alone, by the same rules on every
    row: a lone number is NOT an entry number, on a Grand Prix row either.
  - No `firestore.rules` change: `registrations` create is not field-restricted.
- **English is served from `en.json`, not Google Translate** (`NATIVE_TARGETS`
  in `src/lib/lang.js`). Google now runs only for languages with no locale
  file. Google's banner is hidden in style.css.
- Locale files must stay at exact key parity: run `node scripts/check-locales.js`. (Earlier the check
  was a one-liner comparing flattened keys.)

### Known-unfinished work

- Privacy policy, terms, cookie policy and accessibility statement pages:
  agreed, not written. Business details were never supplied.
- Fabricated content to remove, confirmed with the owner: the three named
  testimonials in `locales/*.json`, and the eight invented posts in
  `components/InstagramFeed.jsx`.
- Accessibility: alt text, keyboard focus, contrast, button labels.
- No account-deletion flow, which Amendment 13 now makes a legal matter.
- No rate limiting on `/api/file` or `/api/image`, and no spend
  cap on Vercel or GCP. The owner has already had one billing incident.
