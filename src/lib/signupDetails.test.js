// Reading a stored sign-up back, for the admin list and "my competitions":
// records from before Grand Prix and the second photographer, and after.
import { packageTags, signupDetails } from "./signupDetails";

const t = (key) => key;
const regular = (id) => `regular:${id}`;
const tags = (reg, perDay) => packageTags(signupDetails(reg), t, regular, { perDay });

const OLD_ONE_DAY = { day: "Friday", packages: ["photos", "priority"], dayPackages: [], deposit: "typed by hand" };
const OLD_TWO_DAYS = {
  day: "Friday + Saturday", packages: ["photos", "video"],
  dayPackages: [{ day: "Friday", package: "Photos — 60 ₪" }, { day: "Saturday", package: "Video — 150 ₪" }],
};
const NEW_ONE_DAY = {
  day: "Friday", packages: ["short_extended", "priority"], dayPackages: [],
  grandPrixClass: "gp115", secondRound: true,
  secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["short_extended"] },
  totalAmount: 430, depositAmount: 172, currency: "ILS",
};
const NEW_TWO_DAYS = {
  day: "Friday + Saturday", packages: ["photos", "video"],
  dayPackages: [
    { day: "Friday", package: "Photos — 130 ₪", packageId: "photos" },
    { day: "Saturday", package: "Video — 310 ₪", packageId: "video", grandPrixClass: "gp100", secondRound: true },
  ],
  secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["photos", "video"] },
  totalAmount: 470, depositAmount: 188, currency: "ILS",
};

describe("a sign-up from before", () => {
  test("has no money, no Grand Prix and no second photographer, whatever its old deposit text says", () => {
    const d = signupDetails(OLD_ONE_DAY);
    expect(d).toMatchObject({ secondShooter: false, total: null, deposit: null, grandPrix: [] });
  });

  test("lists its packages as before", () => {
    expect(tags(OLD_ONE_DAY, true)).toEqual(["regular:photos", "regular:priority"]);
    expect(tags(OLD_TWO_DAYS, true)).toEqual(["Friday · Photos — 60 ₪", "Saturday · Video — 150 ₪"]);
    expect(tags(OLD_TWO_DAYS, false)).toEqual(["regular:photos", "regular:video"]);
  });

  test("an empty or damaged record does not crash", () => {
    expect(signupDetails({})).toMatchObject({ days: [], grandPrix: [], secondShooter: false, total: null });
    expect(signupDetails(undefined).days).toEqual([]);
    expect(tags({ dayPackages: [null] }, true)).toEqual([]);
  });
});

describe("a sign-up with the new options", () => {
  test("one day: class, second round, second photographer and money", () => {
    expect(signupDetails(NEW_ONE_DAY)).toMatchObject({
      secondShooter: true, total: 430, deposit: 172, currency: "ILS",
      grandPrix: [{ day: null, classId: "gp115", secondRound: true }],
    });
  });

  test("one day: the second photographer's package names, not the regular prices", () => {
    expect(tags(NEW_ONE_DAY, true)).toEqual(["competition.secondShooter.names.short_extended", "regular:priority"]);
  });

  test("several days: Grand Prix is listed with its own day", () => {
    expect(signupDetails(NEW_TWO_DAYS).grandPrix).toEqual([{ day: "Saturday", classId: "gp100", secondRound: true }]);
  });

  test("several days with a second photographer are listed per day on both screens", () => {
    const expected = ["Friday · Photos — 130 ₪", "Saturday · Video — 310 ₪"];
    expect(tags(NEW_TWO_DAYS, true)).toEqual(expected);
    expect(tags(NEW_TWO_DAYS, false)).toEqual(expected);
  });

  test("priority on a several-day sign-up is listed once, after the days", () => {
    const reg = { ...NEW_TWO_DAYS, packages: ["photos", "video", "priority"] };
    expect(tags(reg, true)).toEqual(["Friday · Photos — 130 ₪", "Saturday · Video — 310 ₪", "regular:priority"]);
  });

  test("an unknown class id is ignored", () => {
    expect(signupDetails({ ...NEW_ONE_DAY, grandPrixClass: "gp999" }).grandPrix).toEqual([]);
  });

  test("second photographer on one day only (scope \"day\")", () => {
    const reg = {
      ...NEW_TWO_DAYS,
      dayPackages: [
        { day: "Friday", package: "A", packageId: "photos", secondShooter: true },
        { day: "Saturday", package: "B", packageId: "video" },
      ],
    };
    expect(signupDetails(reg).days.map((d) => d.secondShooter)).toEqual([true, false]);
  });

  test("money that is not a number is not money", () => {
    expect(signupDetails({ totalAmount: "430", depositAmount: null })).toMatchObject({ total: null, deposit: null });
  });
});
