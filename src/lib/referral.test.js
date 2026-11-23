// The referral code as the sign-up form handles it: forgiving about how it is
// written, strict about what it is, and remembered through a login (storage may throw).
const R = require("./referral");
const wheel = require("../../functions/lib/wheel.js");

beforeEach(() => { window.localStorage.clear(); R.clearRef(); });

test("normaliseReferral accepts every reasonable way of writing a code, and agrees with the server", () => {
  for (const typed of ["FR-AB23CD", "fr-ab23cd", " FR AB23CD ", "ab23cd", "FRAB23CD", "fr_ab23cd"]) {
    expect(R.normaliseReferral(typed)).toBe("FR-AB23CD");
    expect(R.normaliseReferral(typed)).toBe(wheel.normaliseReferralCode(typed));
  }
});

test("normaliseReferral refuses anything that cannot be a code", () => {
  for (const bad of ["", "abc", "FR-AB23C", "FR-AB23CDE", "FR-AB01CD", "FR-ABIOCD", "LD-AB23CD1", null, undefined, 5, "x".repeat(60)]) {
    expect(R.normaliseReferral(bad)).toBe(null);
    expect(wheel.normaliseReferralCode(bad)).toBe(null);
  }
});

test("a ?ref= link is read, remembered and can be cleared", () => {
  expect(R.refFromSearch("?ref=fr-ab23cd&utm=x")).toBe("FR-AB23CD");
  expect(R.refFromSearch("?other=1")).toBe(null);
  expect(R.refFromSearch("?ref=nonsense")).toBe(null);
  expect(R.captureRef("?ref=FR-AB23CD")).toBe("FR-AB23CD");
  expect(R.readRef()).toBe("FR-AB23CD");
  R.clearRef();
  expect(R.readRef()).toBe(null);
});

test("a malformed ?ref= is ignored and does not replace a good remembered one", () => {
  R.captureRef("?ref=FR-AB23CD");
  expect(R.captureRef("?ref=garbage")).toBe(null);
  expect(R.readRef()).toBe("FR-AB23CD");
});

test("when storage throws, the code still survives for this visit and nothing crashes", () => {
  const throwing = () => { throw new Error("SecurityError"); };
  const get = jest.spyOn(Storage.prototype, "getItem").mockImplementation(throwing);
  const set = jest.spyOn(Storage.prototype, "setItem").mockImplementation(throwing);
  const del = jest.spyOn(Storage.prototype, "removeItem").mockImplementation(throwing);
  expect(() => R.captureRef("?ref=FR-AB23CD")).not.toThrow();
  expect(R.readRef()).toBe("FR-AB23CD");
  expect(() => R.clearRef()).not.toThrow();
  get.mockRestore(); set.mockRestore(); del.mockRestore();
});
