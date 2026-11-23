// functions/handlers.js
//
// The callables of the prize wheel, as a factory over injected
// dependencies (the database, the clock, the error class), so that the logic can
// be tested with a fake Firestore. functions/index.js builds the real thing.
//
//   spin            a customer spins ONE order or ONE spin credit (or an admin/tester spins a TEST)
//   redeemPrize     the admin spends a prize on a later, paid order
//   savePrizeExtra  the winner gives the details the team / jackpot prizes need
//   checkPrizeCode  a customer asks whether a code they typed is usable (read-only)
//   getReferralCode a customer gets (and keeps) their own referral code
//   grantReferral   the admin, after marking a deposit paid: credit the referrer
//   grantSpins      the admin gives a customer extra spins (credits)
//
// Every write goes through the Admin SDK inside a transaction, and
// firestore.rules lets clients only READ users/{uid}/prizes, so a prize document
// is genuine by construction. Errors are HttpsError whose `details` is a short
// machine code the page turns into a friendly message.

const { ADMIN_EMAIL } = require("./config");
const W = require("./lib/wheel");
const { PRIZES, REFERRAL_CREDIT_CAP } = require("./prizes");

/** machine code -> HttpsError code */
const CODES = {
  "not-signed-in": "unauthenticated",
  "wheel-ended": "failed-precondition",
  "bad-order": "invalid-argument",
  "bad-request": "invalid-argument",
  "order-not-found": "not-found",
  "order-not-yours": "permission-denied",
  "order-too-late": "failed-precondition",
  "not-tester": "permission-denied",
  "not-admin": "permission-denied",
  "prize-not-found": "not-found",
  "already-submitted": "already-exists",
  // spin credits and referral
  "bad-credit": "invalid-argument",
  "credit-not-found": "not-found",
  "credit-used": "failed-precondition",
  "bad-count": "invalid-argument",
  "note-required": "invalid-argument",
  "no-orders": "failed-precondition",
  // redemption reasons (functions/lib/wheel.js checkRedeem)
  "already-redeemed": "failed-precondition",
  expired: "failed-precondition",
  "capped-limit": "failed-precondition",
  "wrong-owner": "failed-precondition",
  "same-order": "failed-precondition",
  unpaid: "failed-precondition",
  "not-later": "failed-precondition",
  // extra details (validateExtra)
  "wrong-type": "failed-precondition",
  consent: "invalid-argument",
  count: "invalid-argument",
  incomplete: "invalid-argument",
  contact: "invalid-argument",
  duplicate: "invalid-argument",
  same: "invalid-argument",
};

const MESSAGES = {
  "not-signed-in": "Please sign in.",
  "wheel-ended": "The wheel has ended.",
  "not-tester": "Test spins are not available for this account.",
  "not-admin": "Only the admin can do this.",
  "no-orders": "This customer has no order yet.",
};

const isOrderId = (id) => typeof id === "string" && /^[A-Za-z0-9]{10,40}$/.test(id);
const isUid = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const lower = (s) => String(s || "").trim().toLowerCase();
/** Digits of a phone number, Israeli numbers brought to one form (+972 5x... = 05x...); null when too short to be a phone. */
const phoneDigits = (raw) => {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("972")) d = `0${d.slice(3)}`;
  return d.length >= 7 ? d : null;
};
const toMs = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : typeof v === "number" ? v : null);

/**
 * @param {object} deps
 *   db               Firestore (Admin SDK or a fake): doc(), collection(), runTransaction()
 *   HttpsError       firebase-functions' error class
 *   now              () => Date
 *   serverTimestamp  () => the field value that stamps the server's time
 *   testEmails       () => comma-separated emails allowed to run TEST spins, besides the admin
 *   randomInt        optional, for tests
 */
function makeHandlers({ db, HttpsError, now, serverTimestamp, testEmails, randomInt, log = console.log }) {
  const fail = (machine) => new HttpsError(CODES[machine] || "internal", MESSAGES[machine] || machine, machine);

  const requireUser = (request) => {
    if (!request.auth || !request.auth.uid) throw fail("not-signed-in");
    return { uid: request.auth.uid, email: lower(request.auth.token && request.auth.token.email) };
  };
  const requireAdmin = (request) => {
    const user = requireUser(request);
    if (user.email !== ADMIN_EMAIL) throw fail("not-admin");
    return user;
  };
  const isTester = (email) =>
    !!email && (email === ADMIN_EMAIL || lower(testEmails()).split(",").map((s) => s.trim()).filter(Boolean).includes(email));

  const prizePath = (uid, orderId) => `users/${uid}/prizes/${orderId}`;
  const shape = (d) => ({
    prize: { id: d.prizeId, label: d.label, tier: d.tier },
    code: d.code,
    validUntil: d.validUntil,
    orderId: d.orderId,
    creditId: d.creditId || null,
    index: PRIZES.findIndex((p) => p.id === d.prizeId),
  });
  /** A prize row with its identity (the document id) for the rules module. */
  const withId = (snap) => ({ ...snap.data(), docId: snap.id });
  const creditPath = (uid, creditId) => `users/${uid}/spinCredits/${creditId}`;
  /** The customer's registrations (Admin SDK read), newest first. */
  const registrationsOf = async (tx, uid) => {
    const res = await tx.get(db.collection("registrations").where("userId", "==", uid));
    return res.docs
      .map((d) => ({ id: d.id, ...d.data(), at: toMs(d.data().submittedAt) }))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  };

  /* ── spin ──────────────────────────────────────────────────────────────── */
  async function spin(request) {
    const { uid, email } = requireUser(request);
    const data = request.data || {};

    // A TEST spin: only the exact value `true` (a click event or the string
    // "true" is a real spin and fails as one). Draws with the real weights,
    // writes NOTHING, needs no order, ignores the end date.
    if (data.test === true) {
      if (!isTester(email)) throw fail("not-tester");
      const prize = W.drawPrize(randomInt);
      return {
        test: true,
        prize: { id: prize.id, label: prize.label, tier: prize.tier },
        code: "TEST",
        validUntil: W.prizeValidUntil(now()),
        orderId: null,
        creditId: null,
        index: PRIZES.findIndex((p) => p.id === prize.id),
      };
    }

    // A spin credit: { creditId } instead of { orderId }.
    if (data.creditId !== undefined) return spinCredit(uid, data.creditId);

    const { orderId } = data;
    if (!isOrderId(orderId)) throw fail("bad-order");
    if (!W.wheelOpen(now())) throw fail("wheel-ended");

    return db.runTransaction(async (tx) => {
      // The existence of this document IS "this order has been spun": a retry, a
      // double click or a second tab gets the stored prize back, never a new draw.
      const prizeRef = db.doc(prizePath(uid, orderId));
      const existing = await tx.get(prizeRef);
      if (existing.exists) return shape(existing.data());

      const orderSnap = await tx.get(db.doc(`registrations/${orderId}`));
      const o = orderSnap.exists ? orderSnap.data() : null;
      const reason = W.checkSpinOrder({
        uid,
        order: o && { userId: o.userId || null, submittedAtMs: toMs(o.submittedAt) },
        now: now(),
      });
      if (reason) throw fail(reason);

      const prize = W.drawPrize(randomInt);
      const doc = {
        prizeId: prize.id,
        label: prize.label,
        tier: prize.tier,
        code: W.makeCode(randomInt),
        orderId,
        // The ORDER's time, not "now": redemption compares it with "a later order".
        issuedAt: toMs(o.submittedAt),
        createdAt: serverTimestamp(),
        // 100 days from the day of the WIN (now), end of that day in Israel.
        validUntil: W.prizeValidUntil(now()),
        redeemed: null,
        extra: null,
      };
      tx.create(prizeRef, doc);
      return shape(doc);
    });
  }

  /* A spin credit: the same idempotent transaction as an order. The prize is
     written under the CREDIT's id (so a retry finds it and never rerolls), with
     `orderId` pointing at the credit's SOURCE order, which is what keeps "never
     on the order it was won on" and "only a later order" meaningful. */
  async function spinCredit(uid, creditId) {
    if (!isOrderId(creditId)) throw fail("bad-credit");
    if (!W.wheelOpen(now())) throw fail("wheel-ended"); // credits end with the wheel
    return db.runTransaction(async (tx) => {
      const prizeRef = db.doc(prizePath(uid, creditId));
      const existing = await tx.get(prizeRef);
      if (existing.exists) return shape(existing.data());

      const creditRef = db.doc(creditPath(uid, creditId));
      const creditSnap = await tx.get(creditRef);
      const credit = creditSnap.exists ? creditSnap.data() : null;
      const reason = W.checkSpinCredit({ credit });
      if (reason) throw fail(reason);

      const prize = W.drawPrize(randomInt);
      const doc = {
        prizeId: prize.id,
        label: prize.label,
        tier: prize.tier,
        code: W.makeCode(randomInt),
        orderId: credit.sourceOrderId,
        issuedAt: credit.sourceIssuedAt,
        createdAt: serverTimestamp(),
        validUntil: W.prizeValidUntil(now()),
        redeemed: null,
        extra: null,
        creditId,
      };
      tx.create(prizeRef, doc);
      tx.update(creditRef, { usedAt: serverTimestamp(), prizeId: prize.id });
      return shape(doc);
    });
  }

  /* ── redeemPrize (admin) ───────────────────────────────────────────────── */
  async function redeemPrize(request) {
    const admin = requireAdmin(request);
    const { uid, orderId, onOrderId, undo } = request.data || {};
    if (!isUid(uid) || !isOrderId(orderId) || (undo !== true && !isOrderId(onOrderId))) throw fail("bad-request");

    return db.runTransaction(async (tx) => {
      const prizeRef = db.doc(prizePath(uid, orderId));
      const snap = await tx.get(prizeRef);
      if (!snap.exists) throw fail("prize-not-found");

      // A mistaken redemption can be taken back. (Not in the original spec: a
      // small addition so the admin screen keeps the undo it already had.)
      if (undo === true) {
        tx.update(prizeRef, { redeemed: null });
        return { ok: true, redeemed: null };
      }

      const all = await tx.get(db.collection(`users/${uid}/prizes`));
      const targetSnap = await tx.get(db.doc(`registrations/${onOrderId}`));
      const t = targetSnap.exists ? targetSnap.data() : null;
      const reason = W.checkRedeem({
        uid,
        prize: withId(snap),
        allPrizes: all.docs.map(withId),
        target: t && { id: onOrderId, userId: t.userId || null, depositPaid: t.depositPaid === true, submittedAtMs: toMs(t.submittedAt) },
        now: now(),
      });
      if (reason) throw fail(reason);

      tx.update(prizeRef, { redeemed: { at: serverTimestamp(), orderId: onOrderId, by: admin.email } });
      return { ok: true, redeemed: { orderId: onOrderId } };
    });
  }

  /* ── savePrizeExtra (the winner) ───────────────────────────────────────── */
  async function savePrizeExtra(request) {
    const { uid } = requireUser(request);
    const { orderId, extra } = request.data || {};
    if (!isOrderId(orderId)) throw fail("bad-order");

    return db.runTransaction(async (tx) => {
      const prizeRef = db.doc(prizePath(uid, orderId));
      const snap = await tx.get(prizeRef);
      if (!snap.exists) throw fail("prize-not-found");
      const prize = snap.data();
      const invalid = W.validateExtra(prize.prizeId, extra);
      if (invalid) throw fail(invalid);
      if (prize.extra) throw fail("already-submitted"); // once only
      tx.update(prizeRef, { extra: { ...W.cleanExtra(prize.prizeId, extra), submittedAt: serverTimestamp() } });
      return { ok: true };
    });
  }

  /* ── checkPrizeCode (the registration form) ───────────────────────────── */
  // "Is this code usable?", asked by a customer about a code they typed. The
  // lookup happens ONLY inside the caller's own users/{uid}/prizes, so a code
  // that exists but belongs to someone else answers exactly like one that does
  // not exist: nobody can probe other people's codes. The verdict is the same
  // checkPrize that redemption uses (one judge, functions/lib/wheel.js); this
  // only reads, and the code the form then stores on the registration is a hint
  // for Alina, never proof (redeemPrize re-checks everything).
  async function checkPrizeCode(request) {
    const { uid } = requireUser(request);
    const raw = request.data && request.data.code;
    const notFound = { ok: false, reason: "not-found" };

    if (W.isTestCode(raw)) return notFound;   // the test spin's code is never a prize
    const code = W.normaliseCode(raw);
    if (!code) return { ok: false, reason: "bad-code" };

    const path = `users/${uid}/prizes`;
    const found = await db.collection(path).where("code", "==", code).limit(1).get();
    if (found.empty) return notFound;

    const prize = withId(found.docs[0]);
    // The earliest-capped-prize rule needs the customer's whole list, but only
    // for a capped prize: read it then, not for every plain one.
    const all = W.isCapped(prize.prizeId)
      ? (await db.collection(path).get()).docs.map(withId)
      : [prize];
    const reason = W.codeReason(W.checkPrize({ prize, allPrizes: all, now: now() }));
    if (reason) return { ok: false, reason };
    return { ok: true, prize: { prizeId: prize.prizeId, label: prize.label, tier: prize.tier }, validUntil: prize.validUntil };
  }

  /* ── grantSpins (admin) ───────────────────────────────────────────────── */
  // Extra spins for a customer, e.g. a parent ordering for several children.
  // One credit document per spin (so each is spent atomically), all sharing a
  // grantId; each records who gave it and why. The credit documents are the
  // audit trail (clients cannot write them), and one log line is written too.
  async function grantSpins(request) {
    const admin = requireAdmin(request);
    const { uid, count, note } = request.data || {};
    if (!isUid(uid)) throw fail("bad-request");
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 10) throw fail("bad-count");
    const why = typeof note === "string" ? note.trim() : "";
    if (!why) throw fail("note-required");
    if (!W.wheelOpen(now())) throw fail("wheel-ended"); // credits end with the wheel, so a new one would be useless

    const grantId = W.randomCreditId(randomInt);
    const ids = Array.from({ length: count }, () => W.randomCreditId(randomInt));
    await db.runTransaction(async (tx) => {
      const regs = await registrationsOf(tx, uid);
      if (!regs.length) throw fail("no-orders");
      const source = regs[0]; // the latest order: the credit prize is "won on" it
      for (const id of ids) {
        tx.create(db.doc(creditPath(uid, id)), {
          reason: "admin",
          sourceOrderId: source.id,
          sourceIssuedAt: source.at,
          createdAt: serverTimestamp(),
          usedAt: null,
          prizeId: null,
          grantedBy: admin.email,
          note: why.slice(0, 200),
          grantId,
        });
      }
    });
    log(JSON.stringify({ event: "grantSpins", uid, count, grantId, by: admin.email }));
    return { ok: true, granted: count, grantId };
  }

  /* ── getReferralCode (the customer) ───────────────────────────────────── */
  // A stable code per customer. Stored at users/{uid}/referral/me (the owner can
  // read it) and, for the lookup, at referralCodes/{code} -> { uid } (nobody but
  // the functions can read it). Needs at least one order: the credits it earns
  // are "won on" that order.
  async function getReferralCode(request) {
    const { uid } = requireUser(request);
    return db.runTransaction(async (tx) => {
      const mine = db.doc(`users/${uid}/referral/me`);
      const have = await tx.get(mine);
      if (have.exists) return { code: have.data().code };

      const regs = await registrationsOf(tx, uid);
      if (!regs.length) throw fail("no-orders");

      let code = null;
      for (let i = 0; i < 8 && !code; i += 1) {
        const tryCode = W.makeReferralCode(randomInt);
        const taken = await tx.get(db.doc(`referralCodes/${tryCode}`));
        if (!taken.exists) code = tryCode;
      }
      if (!code) throw fail("internal");
      tx.create(mine, { code, createdAt: serverTimestamp() });
      tx.create(db.doc(`referralCodes/${code}`), { uid, createdAt: serverTimestamp() });
      return { code };
    });
  }

  /* ── grantReferral (admin) ────────────────────────────────────────────── */
  // Called by the admin page right after it marks a deposit paid. Answers
  // { ok: true, granted: true } or { ok: true, granted: false, reason } where
  // the reason is for the log, not an error (most orders have no referral at
  // all). Everything is decided from the database; the client's word is only
  // the order id. Idempotent: the credit id is derived from the FRIEND, so a
  // retry, a second click, or un-marking and re-marking the deposit finds the
  // same credit and does nothing.
  async function grantReferral(request) {
    const admin = requireAdmin(request);
    const { orderId } = request.data || {};
    if (!isOrderId(orderId)) throw fail("bad-order");
    const no = (reason) => ({ ok: true, granted: false, reason });
    if (!W.wheelOpen(now())) return no("wheel-ended");

    return db.runTransaction(async (tx) => {
      const orderSnap = await tx.get(db.doc(`registrations/${orderId}`));
      if (!orderSnap.exists) return no("order-not-found");
      const o = orderSnap.data();
      if (o.depositPaid !== true) return no("unpaid");
      const code = W.normaliseReferralCode(o.referredBy);
      if (!code) return no("no-referral");
      const friendUid = o.userId;
      if (!friendUid) return no("no-friend");

      const codeSnap = await tx.get(db.doc(`referralCodes/${code}`));
      if (!codeSnap.exists) return no("unknown-code");
      const referrerUid = codeSnap.data().uid;
      if (referrerUid === friendUid) return no("self");

      const creditId = W.referralCreditId(friendUid);
      const creditRef = db.doc(creditPath(referrerUid, creditId));
      if ((await tx.get(creditRef)).exists) return no("already-granted");

      const friendRegs = await registrationsOf(tx, friendUid);
      const referrerRegs = await registrationsOf(tx, referrerUid);
      if (!referrerRegs.length) return no("referrer-no-orders");

      // Self-referral: the same person under another account shows up as the
      // same email or phone on their sign-ups (best effort: the contact box is free text).
      const emails = new Set(referrerRegs.map((r) => lower(r.userEmail)).filter(Boolean));
      const phones = new Set(referrerRegs.map((r) => phoneDigits(r.contact)).filter(Boolean));
      const sameEmail = (r) => lower(r.userEmail) && emails.has(lower(r.userEmail));
      const samePhone = (r) => phoneDigits(r.contact) && phones.has(phoneDigits(r.contact));
      if (friendRegs.some((r) => sameEmail(r) || samePhone(r))) return no("self");

      // A NEW customer: no registration of theirs older than this one.
      const mine = toMs(o.submittedAt) || 0;
      if (friendRegs.some((r) => r.id !== orderId && (r.at || 0) <= mine)) return no("not-new");

      const used = await tx.get(db.collection(`users/${referrerUid}/spinCredits`).where("reason", "==", "referral"));
      if (used.docs.length >= REFERRAL_CREDIT_CAP) return no("cap-reached");

      const source = referrerRegs[0];
      tx.create(creditRef, {
        reason: "referral",
        sourceOrderId: source.id,
        sourceIssuedAt: source.at,
        friendUid,
        friendOrderId: orderId,
        createdAt: serverTimestamp(),
        usedAt: null,
        prizeId: null,
        grantedBy: admin.email,
        note: "",
      });
      return { ok: true, granted: true };
    });
  }

  return { spin, redeemPrize, savePrizeExtra, checkPrizeCode, grantSpins, getReferralCode, grantReferral };
}

module.exports = { makeHandlers };
