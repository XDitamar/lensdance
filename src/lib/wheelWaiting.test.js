// When the "the wheel is waiting" popup shows, and which spins are available.
// Firebase is mocked: only the pure rules and the guarded storage are tested here.
jest.mock("../firebase", () => ({ db: {}, auth: { currentUser: { uid: "u1" } }, app: {}, USE_EMULATORS: false }));
jest.mock("firebase/firestore", () => ({ collection: jest.fn(), doc: jest.fn(), getDocs: jest.fn(), getDoc: jest.fn(), query: jest.fn(), where: jest.fn() }));
jest.mock("./competitions", () => ({ fetchMyRegistrations: jest.fn() }));
jest.mock("./functions", () => ({}));

const W = require("./wheelWaiting");
const S = require("./wheelSources");

const NOW = new Date("2026-11-20T10:00:00Z");
const order = (id, over = {}) => ({ id, label: id, submittedAt: Date.parse("2026-11-10T10:00:00Z"), depositPaid: false, ...over });
const base = {
  pathname: "/", signedIn: true, wheelOpen: true, total: 1, fingerprint: "o:A", seen: "", shownThisVisit: false, winOpen: false,
};

beforeEach(() => { W._resetMemory(); window.localStorage.clear(); window.sessionStorage.clear(); });

/* ── which spins exist ─────────────────────────────────────────────────── */

test("availableSpins: an unspun order and an unused credit, nothing else", () => {
  const orders = [order("A"), order("B")];
  const prizes = [{ prizeId: "disc-5", orderId: "B", docId: "B" }];
  const credits = [{ id: "C1", usedAt: null }, { id: "C2", usedAt: 5 }];
  const a = S.availableSpins({ orders, prizes, credits, now: NOW });
  expect(a.orders.map((o) => o.id)).toEqual(["A"]);
  expect(a.credits.map((c) => c.id)).toEqual(["C1"]);
  expect(a.total).toBe(2);
  expect(a.fingerprint).toBe("c:C1,o:A");
});

test("availableSpins: a prize won by a credit does not use up its source order", () => {
  const a = S.availableSpins({ orders: [order("A")], prizes: [{ prizeId: "disc-5", orderId: "A", docId: "CRx", creditId: "CRx" }], credits: [], now: NOW });
  expect(a.orders.map((o) => o.id)).toEqual(["A"]);
});

test("availableSpins: after the wheel closes (31.12.2026, Israel time) there is nothing, credits included", () => {
  const a = S.availableSpins({ orders: [order("A")], prizes: [], credits: [{ id: "C1", usedAt: null }], now: new Date("2026-12-31T22:30:00Z") });
  expect(a.total).toBe(0);
});

test("spinLink: one order goes straight to it, anything else to /prize", () => {
  expect(S.spinLink({ orders: [{ id: "A" }], credits: [] })).toBe("/prize?order=A");
  expect(S.spinLink({ orders: [{ id: "A" }, { id: "B" }], credits: [] })).toBe("/prize");
  expect(S.spinLink({ orders: [{ id: "A" }], credits: [{ id: "C" }] })).toBe("/prize");
  expect(S.spinLink({ orders: [], credits: [{ id: "C" }] })).toBe("/prize");
});

/* ── when the popup shows ──────────────────────────────────────────────── */

test("shown for a signed-in customer with a spin, on an ordinary page", () => {
  expect(W.shouldShow(base)).toBe(true);
  expect(W.shouldShow({ ...base, pathname: "/pricing" })).toBe(true);
  expect(W.shouldShow({ ...base, pathname: "/me" })).toBe(true);
});

test("not shown to a visitor, with no spin, or after the wheel closed", () => {
  expect(W.shouldShow({ ...base, signedIn: false })).toBe(false);
  expect(W.shouldShow({ ...base, total: 0, fingerprint: "" })).toBe(false);
  expect(W.shouldShow({ ...base, wheelOpen: false })).toBe(false);
});

test("never on the wheel page, the rules page, admin, login, sign-up, or the register flow", () => {
  for (const pathname of ["/prize", "/prize/", "/prize-terms", "/admin", "/admin/registrations", "/login", "/signup", "/sms-login", "/forgot-password", "/reset-password", "/register"]) {
    expect(W.shouldShow({ ...base, pathname })).toBe(false);
  }
  // and pages that merely start with similar letters are ordinary pages
  for (const pathname of ["/prizes-blog", "/administrators", "/registered", "/pricing", "/my-competitions"]) {
    expect(W.shouldShow({ ...base, pathname })).toBe(true);
  }
});

test("never on top of the win popup, and only once per visit", () => {
  expect(W.shouldShow({ ...base, winOpen: true })).toBe(false);
  expect(W.shouldShow({ ...base, shownThisVisit: true })).toBe(false);
});

test("a dismissal is remembered, and the popup returns ONLY for a NEW spin", () => {
  expect(W.shouldShow({ ...base, fingerprint: "o:A", seen: "o:A" })).toBe(false);
  expect(W.shouldShow({ ...base, fingerprint: "c:C1,o:A", seen: "o:A" })).toBe(true);       // a credit appeared
  expect(W.shouldShow({ ...base, fingerprint: "o:A", seen: "o:A,o:B" })).toBe(false);       // one was used: nothing NEW
  expect(W.shouldShow({ ...base, fingerprint: "o:Z", seen: "o:A" })).toBe(true);
});

/* ── storage that may throw ────────────────────────────────────────────── */

test("the dismissal survives in localStorage", () => {
  W.writeSeen("o:A");
  expect(W.readSeen()).toBe("o:A");
  expect(window.localStorage.getItem("ld.wheelWaiting")).toBe("o:A");
});

test("when localStorage and sessionStorage THROW, it still works for this visit (memory) and never crashes", () => {
  const throwing = () => { throw new Error("SecurityError"); };
  const ls = jest.spyOn(Storage.prototype, "getItem").mockImplementation(throwing);
  const ss = jest.spyOn(Storage.prototype, "setItem").mockImplementation(throwing);
  expect(() => W.writeSeen("o:A")).not.toThrow();
  expect(W.readSeen()).toBe("o:A");
  expect(() => W.writeShownThisVisit()).not.toThrow();
  expect(W.readShownThisVisit()).toBe(true);
  ls.mockRestore();
  ss.mockRestore();
});

test("with nothing stored the customer has seen nothing", () => {
  expect(W.readSeen()).toBe("");
  expect(W.readShownThisVisit()).toBe(false);
});
