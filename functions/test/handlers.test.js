// The three callables, with a fake Firestore (serial transactions, create-once).
// Real concurrency is checked against the emulator in the end-to-end run.
const test = require("node:test");
const assert = require("node:assert/strict");
const { HttpsError } = require("firebase-functions/v2/https");
const { makeHandlers } = require("../handlers");
const { PRIZES, REFERRAL_CREDIT_CAP } = require("../prizes");

const ADMIN = "lensdance29@gmail.com";
const ORDER_A = "AAAAAAAAAAAAAAAAAAAA";
const ORDER_B = "BBBBBBBBBBBBBBBBBBBB";
const ORDER_C = "CCCCCCCCCCCCCCCCCCCC";
const T = (iso) => Date.parse(iso);
const NOW = new Date("2026-11-01T10:00:00Z");

/** A tiny in-memory Firestore: paths -> data, transactions run one at a time. */
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  let queue = Promise.resolve();
  const snap = (path) => ({
    exists: store.has(path),
    id: path.split("/").pop(),
    data: () => (store.has(path) ? structuredClone(store.get(path)) : undefined),
  });
  const kids = (col) =>
    [...store.keys()].filter((k) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/"));
  const makeCol = (path, filter, max) => ({
    path,
    filter,
    max,
    kind: "col",
    where: (field, op, value) => makeCol(path, { field, op, value }, max),
    limit: (n) => makeCol(path, filter, n),
    async get() {
      let docs = kids(path).map(snap);
      if (filter) docs = docs.filter((d) => d.data()[filter.field] === filter.value);
      if (max) docs = docs.slice(0, max);
      return { docs, empty: docs.length === 0 };
    },
  });
  const db = {
    store,
    doc: (path) => ({ path, kind: "doc" }),
    // a collection, which can also be queried: where(field, "==", value).limit(n).get()
    collection: (path) => makeCol(path, null, null),
    runTransaction(fn) {
      const run = queue.then(async () => {
        const writes = [];
        const tx = {
          get: async (ref) => {
            if (ref.kind !== "col") return snap(ref.path);
            let docs = kids(ref.path).map(snap);
            if (ref.filter) docs = docs.filter((d) => d.data()[ref.filter.field] === ref.filter.value);
            return { docs, empty: docs.length === 0 };
          },
          create(ref, data) {
            if (store.has(ref.path) || writes.some((w) => w.path === ref.path)) {
              throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 });
            }
            writes.push({ path: ref.path, data: structuredClone(data) });
          },
          update(ref, data) {
            if (!store.has(ref.path)) throw Object.assign(new Error("NOT_FOUND"), { code: 5 });
            writes.push({ path: ref.path, data: structuredClone(data), merge: true });
          },
        };
        const out = await fn(tx);
        for (const w of writes) store.set(w.path, w.merge ? { ...store.get(w.path), ...w.data } : w.data);
        return out;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
  return db;
}

const make = (seed, over = {}) => {
  const db = fakeDb(seed);
  return {
    db,
    h: makeHandlers({
      db,
      HttpsError,
      now: () => NOW,
      serverTimestamp: () => "SERVER_TIME",
      testEmails: () => "",
      ...over,
    }),
  };
};
const asUser = (uid, email, data) => ({ auth: { uid, token: { email } }, data });
const code = async (p) => {
  try { await p; } catch (e) { return e.details; }
  return "NO ERROR";
};

const order = (userId, iso = "2026-10-20T10:00:00Z", depositPaid = false) => ({ userId, submittedAt: T(iso), depositPaid });

/* ── spin: real ────────────────────────────────────────────────────────── */

test("spin: a customer's order gets a prize, saved once under their own data", async () => {
  const { db, h } = make({ [`registrations/${ORDER_A}`]: order("u1") });
  const out = await h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }));
  assert.match(out.code, /^LD-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(out.orderId, ORDER_A);
  assert.equal(out.validUntil, "2027-02-09"); // won 1.11.2026 + 100 days
  assert.equal(PRIZES[out.index].id, out.prize.id);
  const saved = db.store.get(`users/u1/prizes/${ORDER_A}`);
  assert.deepEqual(Object.keys(saved).sort(), ["code", "createdAt", "extra", "issuedAt", "label", "orderId", "prizeId", "redeemed", "tier", "validUntil"]);
  assert.equal(saved.prizeId, out.prize.id);
  assert.equal(saved.issuedAt, T("2026-10-20T10:00:00Z"));   // the ORDER's time
  assert.equal(saved.createdAt, "SERVER_TIME");
  assert.equal(saved.redeemed, null);
  assert.equal(saved.extra, null);
});

test("spin: asking again returns the stored prize unchanged (no reroll)", async () => {
  const { db, h } = make({ [`registrations/${ORDER_A}`]: order("u1") });
  const first = await h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }));
  for (let i = 0; i < 20; i += 1) {
    assert.deepEqual(await h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A })), first);
  }
  assert.equal([...db.store.keys()].filter((k) => k.startsWith("users/u1/prizes/")).length, 1);
});

test("spin: two spins at the same moment on one order create ONE prize document", async () => {
  const { db, h } = make({ [`registrations/${ORDER_A}`]: order("u1") });
  const results = await Promise.all(Array.from({ length: 8 }, () => h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))));
  assert.equal(new Set(results.map((r) => r.code)).size, 1);
  assert.equal([...db.store.keys()].filter((k) => k.startsWith("users/u1/prizes/")).length, 1);
});

test("spin: refused for not signed in, a bad id, someone else's order, a missing order, a late order and after the end", async () => {
  const seed = {
    [`registrations/${ORDER_A}`]: order("u2"),
    [`registrations/${ORDER_B}`]: order("u1", "2027-01-02T10:00:00Z"),
    [`registrations/${ORDER_C}`]: order(null),
  };
  const { db, h } = make(seed);
  assert.equal(await code(h.spin({ auth: null, data: { orderId: ORDER_A } })), "not-signed-in");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: "../users/u2" }))), "bad-order");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", {}))), "bad-order");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))), "order-not-yours");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_C }))), "order-not-yours");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: "ZZZZZZZZZZZZZZZZZZZZ" }))), "order-not-found");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_B }))), "order-too-late");
  const late = make(seed, { now: () => new Date("2027-01-02T10:00:00Z") });
  assert.equal(await code(late.h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))), "wheel-ended");
  assert.equal([...db.store.keys()].filter((k) => k.startsWith("users/")).length, 0); // nothing was written
});

test("spin: the error carries the machine code in details and a sensible HttpsError code", async () => {
  const { h } = make({});
  await assert.rejects(h.spin({ auth: null, data: {} }), (e) => e instanceof HttpsError && e.code === "unauthenticated" && e.details === "not-signed-in");
  await assert.rejects(h.spin(asUser("u1", "u1@x.com", { orderId: "ZZZZZZZZZZZZZZZZZZZZ" })), (e) => e.code === "not-found");
});

/* ── spin: test mode ───────────────────────────────────────────────────── */

test("spin TEST: admin and listed emails only, random prize, code TEST, writes nothing", async () => {
  const { db, h } = make({}, { testEmails: () => "Tester@X.com, other@x.com" });
  const out = await h.spin(asUser("a", ADMIN, { test: true }));
  assert.equal(out.test, true);
  assert.equal(out.code, "TEST");
  assert.equal(out.orderId, null);
  assert.equal(out.validUntil, "2027-02-09"); // a test spin shows the date a real win would get
  assert.equal(PRIZES[out.index].id, out.prize.id);
  await h.spin(asUser("t", "tester@x.com", { test: true }));
  assert.equal(await code(h.spin(asUser("s", "stranger@x.com", { test: true }))), "not-tester");
  assert.equal(db.store.size, 0);
});

test("spin TEST: ignores the end date, needs no order, and only the exact value true counts", async () => {
  const { h } = make({}, { now: () => new Date("2027-05-05T10:00:00Z") });
  assert.equal((await h.spin(asUser("a", ADMIN, { test: true }))).test, true);
  // a click event, a truthy string or 1 is never a test spin: it is a real spin and fails as one
  for (const bad of ["true", 1, {}, [1]]) {
    assert.equal(await code(h.spin(asUser("a", ADMIN, { test: bad }))), "bad-order");
  }
});

test("spin TEST: with no WHEEL_TEST_EMAILS only the admin may test", async () => {
  const { h } = make({}, { testEmails: () => "" });
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { test: true }))), "not-tester");
  assert.equal(await code(h.spin(asUser("u1", "", { test: true }))), "not-tester");
});

/* ── redeemPrize ───────────────────────────────────────────────────────── */

const prizeDoc = (over = {}) => ({
  prizeId: "disc-5", label: "x", tier: "common", code: "LD-AAAAAA", orderId: ORDER_A,
  issuedAt: T("2026-10-20T10:00:00Z"), createdAt: 1, validUntil: "2027-06-30", redeemed: null, extra: null, ...over,
});
const redeemSeed = (over = {}) => ({
  [`registrations/${ORDER_A}`]: order("u1", "2026-10-20T10:00:00Z", false),
  [`registrations/${ORDER_B}`]: order("u1", "2026-10-25T10:00:00Z", true),
  [`users/u1/prizes/${ORDER_A}`]: prizeDoc(),
  ...over,
});
const redeem = (h, data, email = ADMIN) => h.redeemPrize(asUser("adm", email, { uid: "u1", orderId: ORDER_A, onOrderId: ORDER_B, ...data }));

test("redeemPrize: the admin redeems against a later paid order and it is recorded", async () => {
  const { db, h } = make(redeemSeed());
  await redeem(h, {});
  const saved = db.store.get(`users/u1/prizes/${ORDER_A}`);
  assert.deepEqual(saved.redeemed, { at: "SERVER_TIME", orderId: ORDER_B, by: ADMIN });
});

test("redeemPrize: not signed in and not the admin are refused, and nothing changes", async () => {
  const { db, h } = make(redeemSeed());
  assert.equal(await code(h.redeemPrize({ auth: null, data: {} })), "not-signed-in");
  assert.equal(await code(redeem(h, {}, "u1@x.com")), "not-admin");
  assert.equal(db.store.get(`users/u1/prizes/${ORDER_A}`).redeemed, null);
});

test("redeemPrize: refuses the same order, an unpaid order, an earlier order, someone else's order, twice, and an expired prize", async () => {
  const seed = redeemSeed({
    [`registrations/${ORDER_C}`]: order("u1", "2026-10-26T10:00:00Z", false),
    "registrations/DDDDDDDDDDDDDDDDDDDD": order("u1", "2026-10-10T10:00:00Z", true),
    "registrations/EEEEEEEEEEEEEEEEEEEE": order("u2", "2026-10-26T10:00:00Z", true),
  });
  const { h } = make(seed);
  assert.equal(await code(redeem(h, { onOrderId: ORDER_A })), "same-order");
  assert.equal(await code(redeem(h, { onOrderId: ORDER_C })), "unpaid");
  assert.equal(await code(redeem(h, { onOrderId: "DDDDDDDDDDDDDDDDDDDD" })), "not-later");
  assert.equal(await code(redeem(h, { onOrderId: "EEEEEEEEEEEEEEEEEEEE" })), "wrong-owner");
  assert.equal(await code(redeem(h, { onOrderId: "ZZZZZZZZZZZZZZZZZZZZ" })), "wrong-owner");
  await redeem(h, {});
  assert.equal(await code(redeem(h, {})), "already-redeemed");
  const expired = make(redeemSeed({ [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ validUntil: "2026-10-01" }) }));
  assert.equal(await code(redeem(expired.h, {})), "expired");
  assert.equal(await code(redeem(h, { orderId: "ZZZZZZZZZZZZZZZZZZZZ" })), "prize-not-found");
});

test("redeemPrize: a customer's second capped prize is refused, even after the first was redeemed", async () => {
  const first = prizeDoc({ prizeId: "disc-50", orderId: ORDER_A, issuedAt: T("2026-10-20T10:00:00Z"), code: "LD-CAPONE" });
  const second = prizeDoc({ prizeId: "jackpot", orderId: ORDER_C, issuedAt: T("2026-10-22T10:00:00Z"), code: "LD-CAPTWO" });
  const { db, h } = make(redeemSeed({
    [`users/u1/prizes/${ORDER_A}`]: first,
    [`users/u1/prizes/${ORDER_C}`]: second,
    [`registrations/${ORDER_C}`]: order("u1", "2026-10-22T10:00:00Z", false),
  }));
  assert.equal(await code(redeem(h, { orderId: ORDER_C })), "capped-limit");
  await redeem(h, {});                                               // the earliest capped one goes through
  assert.equal(await code(redeem(h, { orderId: ORDER_C })), "capped-limit"); // they already had their one
  assert.ok(db.store.get(`users/u1/prizes/${ORDER_A}`).redeemed);
  assert.equal(db.store.get(`users/u1/prizes/${ORDER_C}`).redeemed, null);
});

test("redeemPrize: the admin can undo a mistaken redemption", async () => {
  const { db, h } = make(redeemSeed());
  await redeem(h, {});
  await h.redeemPrize(asUser("adm", ADMIN, { uid: "u1", orderId: ORDER_A, undo: true }));
  assert.equal(db.store.get(`users/u1/prizes/${ORDER_A}`).redeemed, null);
  assert.equal(await code(h.redeemPrize(asUser("adm", "u1@x.com", { uid: "u1", orderId: ORDER_A, undo: true }))), "not-admin");
});

/* ── savePrizeExtra ────────────────────────────────────────────────────── */

const friends = Array.from({ length: 5 }, (_, i) => ({ name: `Friend ${i}`, contact: `f${i}@x.com` }));
const teamExtra = { type: "team", friends, consent: true };
const extraSeed = (prizeId) => ({ [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ prizeId }) });

test("savePrizeExtra: the winner saves the team's details once, cleaned", async () => {
  const { db, h } = make(extraSeed("team"));
  const dirty = { ...teamExtra, evil: "x", friends: friends.map((f) => ({ ...f, admin: true })) };
  await h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: dirty }));
  const saved = db.store.get(`users/u1/prizes/${ORDER_A}`).extra;
  assert.deepEqual(Object.keys(saved).sort(), ["consent", "friends", "submittedAt", "type"]);
  assert.equal(saved.friends.length, 5);
  assert.equal(saved.submittedAt, "SERVER_TIME");
  assert.equal(await code(h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: teamExtra }))), "already-submitted");
});

test("savePrizeExtra: the jackpot needs two different competitions", async () => {
  const { h } = make(extraSeed("jackpot"));
  const same = { type: "jackpot", video: { id: "c1", label: "One" }, pack: { id: "c1", label: "One" } };
  assert.equal(await code(h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: same }))), "same");
  const ok = { type: "jackpot", video: { id: "c1", label: "One" }, pack: { id: "c2", label: "Two" } };
  await h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: ok }));
});

test("savePrizeExtra: refused for a prize that takes no details, someone else's prize, a missing prize and bad details", async () => {
  const plain = make(extraSeed("disc-5"));
  assert.equal(await code(plain.h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: teamExtra }))), "wrong-type");
  const { h } = make(extraSeed("team"));
  assert.equal(await code(h.savePrizeExtra(asUser("u2", "u2@x.com", { orderId: ORDER_A, extra: teamExtra }))), "prize-not-found");
  assert.equal(await code(h.savePrizeExtra({ auth: null, data: {} })), "not-signed-in");
  assert.equal(await code(h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: { ...teamExtra, consent: false } }))), "consent");
  assert.equal(await code(h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: { ...teamExtra, friends: friends.slice(0, 4) } }))), "count");
});

test("savePrizeExtra: two saves at the same moment store ONE", async () => {
  const { db, h } = make(extraSeed("team"));
  const results = await Promise.allSettled([1, 2, 3].map(() => h.savePrizeExtra(asUser("u1", "u1@x.com", { orderId: ORDER_A, extra: teamExtra }))));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(db.store.get(`users/u1/prizes/${ORDER_A}`).extra);
});

/* ── checkPrizeCode ────────────────────────────────────────────────────── */

const codeSeed = () => ({
  [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ code: "LD-AB23CD" }),
  [`users/u2/prizes/${ORDER_B}`]: prizeDoc({ code: "LD-ZZ99ZZ", orderId: ORDER_B }),
});
const check = (h, code, uid = "u1") => h.checkPrizeCode(asUser(uid, `${uid}@x.com`, { code }));

test("checkPrizeCode: a customer's own valid code says what it gives", async () => {
  const { h } = make(codeSeed());
  const out = await check(h, "LD-AB23CD");
  assert.deepEqual(out, { ok: true, prize: { prizeId: "disc-5", label: "x", tier: "common" }, validUntil: "2027-06-30" });
});

test("checkPrizeCode: typing it differently finds the same prize", async () => {
  const { h } = make(codeSeed());
  for (const typed of ["ld-ab23cd", "  ab23cd ", "LD AB23CD", "ldab23cd"]) assert.equal((await check(h, typed)).ok, true, typed);
});

test("checkPrizeCode: not found, someone else's code and the test code all give the same answer", async () => {
  const { h } = make(codeSeed());
  const none = await check(h, "LD-QQ22QQ");
  assert.deepEqual(none, { ok: false, reason: "not-found" });
  assert.deepEqual(await check(h, "LD-ZZ99ZZ"), none);        // u2's real code, asked by u1
  assert.deepEqual(await check(h, "TEST"), none);
  assert.deepEqual(await check(h, "LD-TEST"), none);
});

test("checkPrizeCode: a code that cannot be one is bad-code, never a lookup", async () => {
  const { h } = make(codeSeed());
  for (const typed of ["", "   ", "abc", "LD-AB23CDE", "קוד", undefined]) assert.deepEqual(await check(h, typed), { ok: false, reason: "bad-code" }, String(typed));
  assert.deepEqual(await h.checkPrizeCode(asUser("u1", "u1@x.com", {})), { ok: false, reason: "bad-code" });
});

test("checkPrizeCode: redeemed and expired say so", async () => {
  const { h } = make({
    [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ code: "LD-AB23CD", redeemed: { at: 1, orderId: ORDER_B, by: ADMIN } }),
    [`users/u1/prizes/${ORDER_B}`]: prizeDoc({ code: "LD-EXPRD2", orderId: ORDER_B, validUntil: "2026-10-01" }),
  });
  assert.deepEqual(await check(h, "LD-AB23CD"), { ok: false, reason: "redeemed" });
  assert.deepEqual(await check(h, "LD-EXPRD2"), { ok: false, reason: "expired" });
});

test("checkPrizeCode: only the customer's EARLIEST capped prize is usable (the rule is the same one redemption uses)", async () => {
  const { h } = make({
    [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ prizeId: "disc-50", code: "LD-CAPAB2", issuedAt: T("2026-10-20T10:00:00Z") }),
    [`users/u1/prizes/${ORDER_C}`]: prizeDoc({ prizeId: "jackpot", code: "LD-CAPCD3", orderId: ORDER_C, issuedAt: T("2026-10-22T10:00:00Z") }),
  });
  assert.equal((await check(h, "LD-CAPAB2")).ok, true);
  assert.deepEqual(await check(h, "LD-CAPCD3"), { ok: false, reason: "capped-limit" });
});

test("checkPrizeCode: not signed in is an error, and nothing is written", async () => {
  const { db, h } = make(codeSeed());
  const before = JSON.stringify([...db.store.entries()]);
  assert.equal(await code(h.checkPrizeCode({ auth: null, data: { code: "LD-AB23CD" } })), "not-signed-in");
  assert.equal(JSON.stringify([...db.store.entries()]), before);
});

/* ── 100 days from the day of the win ──────────────────────────────────── */

test("spin by order: validUntil is the day of the win + 100 days (not a fixed date)", async () => {
  const early = make({ [`registrations/${ORDER_A}`]: order("u1") }, { now: () => new Date("2026-11-01T10:00:00Z") });
  assert.equal((await early.h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))).validUntil, "2027-02-09");
  const late = make({ [`registrations/${ORDER_A}`]: order("u1") }, { now: () => new Date("2026-12-20T10:00:00Z") });
  assert.equal((await late.h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))).validUntil, "2027-03-30"); // outlives the wheel
});

/* ── spin by credit ────────────────────────────────────────────────────── */

const CR1 = "CRaaaaaaaaaaaaaaaaaa";
const credit = (over = {}) => ({
  reason: "admin", sourceOrderId: ORDER_A, sourceIssuedAt: T("2026-10-20T10:00:00Z"), createdAt: 1,
  usedAt: null, prizeId: null, grantedBy: ADMIN, note: "n", ...over,
});

test("spin by credit: a prize under the credit's id, pointing at the source order, the credit used up", async () => {
  const { db, h } = make({ [`registrations/${ORDER_A}`]: order("u1"), [`users/u1/spinCredits/${CR1}`]: credit() });
  const out = await h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }));
  assert.equal(out.creditId, CR1);
  assert.equal(out.orderId, ORDER_A);
  assert.equal(out.validUntil, "2027-02-09");
  const saved = db.store.get(`users/u1/prizes/${CR1}`);
  assert.equal(saved.orderId, ORDER_A);
  assert.equal(saved.issuedAt, T("2026-10-20T10:00:00Z"));
  assert.equal(saved.creditId, CR1);
  assert.ok(db.store.get(`users/u1/spinCredits/${CR1}`).usedAt, "credit is marked used");
  assert.equal(db.store.has(`users/u1/prizes/${ORDER_A}`), false, "the source ORDER is not marked as spun");
});

test("spin by credit: retries and double clicks return the same prize, one credit spent", async () => {
  const { db, h } = make({ [`registrations/${ORDER_A}`]: order("u1"), [`users/u1/spinCredits/${CR1}`]: credit() });
  const calls = await Promise.all(Array.from({ length: 6 }, () => h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }))));
  assert.equal(new Set(calls.map((c) => c.code)).size, 1);
  assert.equal([...db.store.keys()].filter((k) => k.startsWith("users/u1/prizes/")).length, 1);
});

test("spin by credit: missing, someone else's, malformed", async () => {
  const { h } = make({ [`users/u2/spinCredits/${CR1}`]: credit() });
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }))), "credit-not-found");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { creditId: "x" }))), "bad-credit");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { creditId: 5 }))), "bad-credit");
  assert.equal(await code(h.spin(asUser(undefined, "", { creditId: CR1 }))), "not-signed-in");
});

test("spin by credit: a used credit without a prize cannot be spent again", async () => {
  const { h } = make({ [`users/u1/spinCredits/${CR1}`]: credit({ usedAt: 5, prizeId: "disc-5" }) });
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }))), "credit-used");
});

test("no spin after 31.12.2026: an order, a credit, and a credit that already exists", async () => {
  const after = { now: () => new Date("2027-01-01T10:00:00Z") };
  const { h } = make({ [`registrations/${ORDER_A}`]: order("u1"), [`users/u1/spinCredits/${CR1}`]: credit() }, after);
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }))), "wheel-ended");
  assert.equal(await code(h.spin(asUser("u1", "u1@x.com", { orderId: ORDER_A }))), "wheel-ended");
  // the last day still works, in Israel time
  const last = make({ [`users/u1/spinCredits/${CR1}`]: credit() }, { now: () => new Date("2026-12-31T21:30:00Z") });
  assert.equal((await last.h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }))).creditId, CR1);
});

test("a credit prize keeps the redemption rules: never on its source order, only a later paid one", async () => {
  const seed = {
    [`registrations/${ORDER_A}`]: order("u1", "2026-10-20T10:00:00Z", true),
    [`registrations/${ORDER_B}`]: order("u1", "2026-10-25T10:00:00Z", true),
    [`registrations/${ORDER_C}`]: order("u1", "2026-10-26T10:00:00Z", false),
    [`users/u1/spinCredits/${CR1}`]: credit(),
  };
  const { h } = make(seed);
  await h.spin(asUser("u1", "u1@x.com", { creditId: CR1 }));
  const redeem = (onOrderId) => h.redeemPrize(asUser("a", ADMIN, { uid: "u1", orderId: CR1, onOrderId }));
  assert.equal(await code(redeem(ORDER_A)), "same-order");
  assert.equal(await code(redeem(ORDER_C)), "unpaid");
  assert.equal((await redeem(ORDER_B)).ok, true);
});

test("capped prizes: a credit prize and an order prize on the same source order leave ONE redeemable", async () => {
  const seed = {
    [`registrations/${ORDER_A}`]: order("u1", "2026-10-20T10:00:00Z", true),
    [`registrations/${ORDER_B}`]: order("u1", "2026-10-25T10:00:00Z", true),
    [`users/u1/prizes/${ORDER_A}`]: prizeDoc({ prizeId: "disc-50", orderId: ORDER_A }),
    [`users/u1/prizes/${CR1}`]: prizeDoc({ prizeId: "pack-gift", orderId: ORDER_A, creditId: CR1, code: "LD-CAPAB2" }),
  };
  const { h } = make(seed);
  const tries = [ORDER_A, CR1].map((id) => code(h.redeemPrize(asUser("a", ADMIN, { uid: "u1", orderId: id, onOrderId: ORDER_B }))));
  const results = await Promise.all(tries);
  assert.equal(results.filter((r) => r === "NO ERROR").length, 1, JSON.stringify(results));
  assert.equal(results.filter((r) => r === "capped-limit").length, 1);
});

/* ── grantSpins (admin) ────────────────────────────────────────────────── */

const GS = (data) => asUser("a", ADMIN, data);
const withOrders = () => ({
  [`registrations/${ORDER_A}`]: order("u1", "2026-10-20T10:00:00Z"),
  [`registrations/${ORDER_B}`]: order("u1", "2026-10-25T10:00:00Z"),
});

test("grantSpins: admin only", async () => {
  const { h } = make(withOrders());
  assert.equal(await code(h.grantSpins(asUser("u1", "u1@x.com", { uid: "u1", count: 1, note: "x" }))), "not-admin");
  assert.equal(await code(h.grantSpins(asUser(undefined, "", { uid: "u1", count: 1, note: "x" }))), "not-signed-in");
});

test("grantSpins: 1 to 10 whole spins and a note, nothing else", async () => {
  const { db, h } = make(withOrders());
  for (const count of [0, 11, -1, 2.5, "3", null, undefined, NaN]) {
    assert.equal(await code(h.grantSpins(GS({ uid: "u1", count, note: "x" }))), "bad-count", String(count));
  }
  for (const note of ["", "   ", undefined, null, 5]) {
    assert.equal(await code(h.grantSpins(GS({ uid: "u1", count: 2, note }))), "note-required", String(note));
  }
  assert.equal(await code(h.grantSpins(GS({ uid: "../x", count: 2, note: "x" }))), "bad-request");
  assert.equal([...db.store.keys()].filter((k) => k.includes("spinCredits")).length, 0, "nothing written by the refused calls");
});

test("grantSpins: writes one credit per spin with who, why and a shared grant id", async () => {
  const logged = [];
  const { db, h } = make(withOrders(), { log: (l) => logged.push(l) });
  const out = await h.grantSpins(GS({ uid: "u1", count: 3, note: "  three children  " }));
  assert.equal(out.granted, 3);
  const docs = [...db.store].filter(([k]) => k.startsWith("users/u1/spinCredits/")).map(([k, v]) => ({ id: k.split("/").pop(), ...v }));
  assert.equal(docs.length, 3);
  for (const d of docs) {
    assert.match(d.id, /^CR[A-Za-z0-9]{18}$/);
    assert.equal(d.reason, "admin");
    assert.equal(d.grantedBy, ADMIN);
    assert.equal(d.note, "three children");
    assert.equal(d.usedAt, null);
    assert.equal(d.sourceOrderId, ORDER_B, "the latest order is the source");
    assert.equal(d.grantId, out.grantId);
  }
  assert.equal(new Set(docs.map((d) => d.id)).size, 3);
  assert.equal(JSON.parse(logged[0]).event, "grantSpins");
  assert.equal(JSON.parse(logged[0]).count, 3);
});

test("grantSpins: a customer with no order, and after the wheel closed", async () => {
  const { h } = make({});
  assert.equal(await code(h.grantSpins(GS({ uid: "u1", count: 1, note: "x" }))), "no-orders");
  const after = make(withOrders(), { now: () => new Date("2027-01-01T10:00:00Z") });
  assert.equal(await code(after.h.grantSpins(GS({ uid: "u1", count: 1, note: "x" }))), "wheel-ended");
});

/* ── referral ──────────────────────────────────────────────────────────── */

const reg = (userId, iso, over = {}) => ({ userId, submittedAt: T(iso), depositPaid: false, userEmail: `${userId}@x.com`, contact: "", ...over });
const R = "RRRRRRRRRRRRRRRRRRRR"; // the referrer's order
const F = "FFFFFFFFFFFFFFFFFFFF"; // the friend's order

async function referralSetup(extraSeed = {}, friendOver = {}) {
  const { db, h } = make({
    [`registrations/${R}`]: reg("ref", "2026-10-01T10:00:00Z", { userEmail: "ref@x.com", contact: "050-111-1111" }),
    ...extraSeed,
  });
  const { code: refCode } = await h.getReferralCode(asUser("ref", "ref@x.com", {}));
  db.store.set(`registrations/${F}`, reg("fr", "2026-10-20T10:00:00Z", { userEmail: "fr@x.com", contact: "052-222-2222", referredBy: refCode, depositPaid: true, ...friendOver }));
  return { db, h, refCode };
}
const grant = (h, orderId = F) => h.grantReferral(asUser("a", ADMIN, { orderId }));
const refCredits = (db) => [...db.store.keys()].filter((k) => k.startsWith("users/ref/spinCredits/"));

test("getReferralCode: needs an order, is stable, is unique per customer, and is findable only by the server", async () => {
  const { db, h } = make({ [`registrations/${R}`]: reg("ref", "2026-10-01T10:00:00Z"), [`registrations/${F}`]: reg("fr", "2026-10-02T10:00:00Z") });
  assert.equal(await code(h.getReferralCode(asUser("nobody", "n@x.com", {}))), "no-orders");
  assert.equal(await code(h.getReferralCode(asUser(undefined, "", {}))), "not-signed-in");
  const a = (await h.getReferralCode(asUser("ref", "ref@x.com", {}))).code;
  assert.match(a, /^FR-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal((await h.getReferralCode(asUser("ref", "ref@x.com", {}))).code, a, "stable");
  const b = (await h.getReferralCode(asUser("fr", "fr@x.com", {}))).code;
  assert.notEqual(a, b);
  assert.equal(db.store.get(`referralCodes/${a}`).uid, "ref");
});

test("grantReferral: nothing until the friend's deposit is paid, then exactly one credit", async () => {
  const { db, h } = await referralSetup({}, { depositPaid: false });
  assert.deepEqual(await grant(h), { ok: true, granted: false, reason: "unpaid" });
  assert.equal(refCredits(db).length, 0);
  db.store.set(`registrations/${F}`, { ...db.store.get(`registrations/${F}`), depositPaid: true });
  assert.deepEqual(await grant(h), { ok: true, granted: true });
  const [path] = refCredits(db);
  const c = db.store.get(path);
  assert.equal(c.reason, "referral");
  assert.equal(c.friendUid, "fr");
  assert.equal(c.friendOrderId, F);
  assert.equal(c.sourceOrderId, R);
  assert.equal(c.usedAt, null);
  assert.match(path.split("/").pop(), /^CR[0-9a-f]{18}$/);
});

test("grantReferral: idempotent (retries, double clicks, un-mark and re-mark) never grant twice", async () => {
  const { db, h } = await referralSetup();
  const results = await Promise.all(Array.from({ length: 5 }, () => grant(h)));
  assert.equal(results.filter((r) => r.granted).length, 1);
  assert.equal((await grant(h)).reason, "already-granted");
  assert.equal(refCredits(db).length, 1);
});

test("grantReferral: self-referral is refused by uid, by email and by phone", async () => {
  let s = await referralSetup({}, { userId: "ref" });
  assert.equal((await grant(s.h)).reason, "self");
  assert.equal(refCredits(s.db).length, 0);
  s = await referralSetup({}, { userEmail: "REF@x.com" });
  assert.equal((await grant(s.h)).reason, "self");
  s = await referralSetup({}, { contact: "+972 50 111 1111" });
  assert.equal((await grant(s.h)).reason, "self");
  assert.equal(refCredits(s.db).length, 0);
});

test("grantReferral: the friend must be a NEW customer", async () => {
  const { db, h } = await referralSetup({ [`registrations/OLDOLDOLDOLDOLDOLD1`]: reg("fr", "2026-09-01T10:00:00Z") });
  assert.equal((await grant(h)).reason, "not-new");
  assert.equal(refCredits(db).length, 0);
  // a LATER order of the friend does not stop the first one from counting
  const ok = await referralSetup({ [`registrations/LATERLATERLATERLATER`]: reg("fr", "2026-11-01T10:00:00Z") });
  assert.equal((await grant(ok.h)).granted, true);
});

test("grantReferral: at most REFERRAL_CREDIT_CAP credits per referrer, all ever granted counting", async () => {
  const seed = {};
  for (let i = 0; i < REFERRAL_CREDIT_CAP; i += 1) {
    seed[`users/ref/spinCredits/CR0000000000000000${i}${i}`] = credit({ reason: "referral", usedAt: i % 2 ? 5 : null });
  }
  const { db, h } = await referralSetup(seed);
  assert.equal((await grant(h)).reason, "cap-reached");
  assert.equal(refCredits(db).length, REFERRAL_CREDIT_CAP);
  // admin grants do not count towards the cap
  const fewer = await referralSetup({ "users/ref/spinCredits/CRADMINADMINADMIN11": credit() });
  assert.equal((await grant(fewer.h)).granted, true);
});

test("grantReferral: only the admin, only a real referral, only before the wheel closes", async () => {
  const { db, h } = await referralSetup();
  assert.equal(await code(h.grantReferral(asUser("fr", "fr@x.com", { orderId: F }))), "not-admin");
  assert.equal(await code(h.grantReferral(asUser("a", ADMIN, { orderId: "x" }))), "bad-order");
  db.store.set(`registrations/${F}`, { ...db.store.get(`registrations/${F}`), referredBy: "FR-QQ22QQ" });
  assert.equal((await grant(h)).reason, "unknown-code");
  db.store.set(`registrations/${F}`, { ...db.store.get(`registrations/${F}`), referredBy: undefined });
  assert.equal((await grant(h)).reason, "no-referral");
  assert.equal((await grant(h, "MISSINGMISSINGMISSING")).reason, "order-not-found");
  const closed = await referralSetup();
  const late = makeHandlers({ db: closed.db, HttpsError, now: () => new Date("2027-01-01T10:00:00Z"), serverTimestamp: () => "T", testEmails: () => "" });
  assert.equal((await grant(late)).reason, "wheel-ended");
  assert.equal(refCredits(closed.db).length, 0);
});

test("a referral credit can be spun and its prize is won on the referrer's order", async () => {
  const { db, h } = await referralSetup();
  await grant(h);
  const creditId = refCredits(db)[0].split("/").pop();
  const out = await h.spin(asUser("ref", "ref@x.com", { creditId }));
  assert.equal(out.orderId, R);
  assert.equal(out.creditId, creditId);
});
