// The money of a competition sign-up: one function for the total the form shows,
// the 40% deposit, the priority add-on and what is stored on the registration.
//
// Amounts here are the ILS prices Alina gave, written out on purpose: a changed
// number in pricing.js must be noticed.
import {
  buildOrder, featuresFor, packagePrice, priorityAmount, registrationFields, secondRoundPrice,
} from "./signupOrder";
import {
  DEPOSIT_RATE, PRICE_SETS, SECOND_ROUND_KIND, SECOND_ROUND_PRICES, SECOND_SHOOTER_MODE,
  SECOND_SHOOTER_PACKAGE_IDS, SECOND_SHOOTER_PRIORITY, SECOND_SHOOTER_PRICES, SECOND_SHOOTER_SCOPE,
} from "../config/pricing";
import { GRAND_PRIX_CLASSES } from "../config/grandPrix";

const ALL_ON = { grandPrix: true, secondRound: true, secondShooter: true };
const ALL_OFF = { grandPrix: false, secondRound: false, secondShooter: false };
const REPLACE = { mode: "replace", scope: "order", priority: "regular" };

const FRI = "Friday · 2026-12-04";
const SAT = "Saturday · 2026-12-05";
const gp = (packageId, extra = {}) => ({ packageId, grandPrix: true, grandPrixClass: "gp115", ...extra });

const order = (over = {}) =>
  buildOrder({
    days: [FRI], choices: { [FRI]: { packageId: "photos" } }, secondShooter: false,
    priority: false, features: ALL_ON, setName: "IL", rules: REPLACE, ...over,
  });
const one = (choice, over = {}) => order({ choices: { [FRI]: choice }, ...over });

describe("configuration", () => {
  test("the defaults agreed on 2026-12-01", () => {
    expect(SECOND_SHOOTER_MODE).toBe("replace");
    expect(SECOND_SHOOTER_SCOPE).toBe("order");
    expect(SECOND_SHOOTER_PRIORITY).toBe("regular");
    expect(DEPOSIT_RATE).toBe(0.4);
  });

  test("the four Grand Prix classes", () => {
    expect(GRAND_PRIX_CLASSES).toEqual(["gp85", "gp100", "gp115", "gp125"]);
  });

  test("the ILS second-photographer list and second-round surcharges", () => {
    expect(SECOND_SHOOTER_PACKAGE_IDS).toEqual(["photos", "extended", "short_extended", "video"]);
    expect(SECOND_SHOOTER_PRICES.IL).toEqual({ photos: 130, extended: 210, short_extended: 370, video: 310 });
    expect(SECOND_ROUND_PRICES.IL).toEqual({ solo: { photo: 15, video: 25 }, secondShooter: { photo: 40, video: 30 } });
  });

  test("which surcharge each package takes (the video one covers short and single-fence)", () => {
    expect(SECOND_ROUND_KIND).toEqual({
      photos: "photo", extended: "photo", video: "video", short: "video", obstacle: "video", short_extended: "video",
    });
  });
});

// The abroad table approved on 2026-12-01 (option A for the combined item).
describe("the approved abroad prices", () => {
  test.each([
    ["INTL", { photos: 140, extended: 275, short_extended: 480, video: 455 }, { solo: { photo: 15, video: 35 }, secondShooter: { photo: 45, video: 45 } }],
    ["EU", { photos: 130, extended: 250, short_extended: 445, video: 415 }, { solo: { photo: 15, video: 35 }, secondShooter: { photo: 40, video: 40 } }],
    ["UK", { photos: 120, extended: 230, short_extended: 405, video: 370 }, { solo: { photo: 15, video: 30 }, secondShooter: { photo: 35, video: 35 } }],
  ])("%s", (setName, list, rounds) => {
    expect(SECOND_SHOOTER_PRICES[setName]).toEqual(list);
    expect(SECOND_ROUND_PRICES[setName]).toEqual(rounds);
    expect(featuresFor({ grandPrix: true, secondShooter: true }, setName)).toEqual(ALL_ON);
  });

  test("every price set that exists has every add-on price", () => {
    for (const setName of Object.keys(PRICE_SETS)) {
      expect(Object.keys(SECOND_SHOOTER_PRICES[setName]).sort()).toEqual([...SECOND_SHOOTER_PACKAGE_IDS].sort());
      expect(Object.keys(SECOND_ROUND_PRICES[setName]).sort()).toEqual(["secondShooter", "solo"]);
    }
  });

  test("a visitor in the US pays their own set's amounts, never a mix", () => {
    const o = one(gp("short_extended", { secondRound: true }), { setName: "INTL", secondShooter: true, priority: true });
    expect([o.currency, o.total, o.deposit]).toEqual(["USD", 480 + 45 + 33, 223]);
  });
});

describe("one day, Alina alone (ILS)", () => {
  test.each([
    ["photos", 60, 75], ["extended", 100, 115], ["video", 150, 175], ["short", 80, 105], ["obstacle", 70, 95],
  ])("%s costs %i, and %i with a second round", (id, plain, withRound) => {
    expect(one({ packageId: id }).total).toBe(plain);
    expect(one(gp(id)).total).toBe(plain);
    expect(one(gp(id, { secondRound: true })).total).toBe(withRound);
  });

  test("the combined package is not on the regular list", () => {
    const o = one({ packageId: "short_extended" });
    expect(o.items[0].packageId).toBeNull();
    expect(o.total).toBe(0);
  });
});

describe("one day, with a second photographer (ILS)", () => {
  test.each([
    ["photos", 130, 170], ["extended", 210, 250], ["short_extended", 370, 400], ["video", 310, 340],
  ])("%s costs %i, and %i with a second round", (id, plain, withRound) => {
    expect(one({ packageId: id }, { secondShooter: true }).total).toBe(plain);
    expect(one(gp(id, { secondRound: true }), { secondShooter: true }).total).toBe(withRound);
  });

  test.each(["short", "obstacle"])("%s is not on the second photographer's list", (id) => {
    expect(one({ packageId: id }, { secondShooter: true }).items[0].packageId).toBeNull();
  });

  test.each([
    ["photos", 190, 245], ["extended", 310, 365], ["short_extended", 550, 605], ["video", 460, 515],
  ])("in \"add\" mode %s costs %i, and %i with a second round", (id, plain, withRound) => {
    const rules = { ...REPLACE, mode: "add" };
    expect(one({ packageId: id }, { secondShooter: true, rules }).total).toBe(plain);
    expect(one(gp(id, { secondRound: true }), { secondShooter: true, rules }).total).toBe(withRound);
  });
});

describe("priority and deposit", () => {
  test("priority stays +30 ILS, with or without a second photographer", () => {
    expect(priorityAmount("IL", false)).toBe(30);
    expect(priorityAmount("IL", true)).toBe(30);
    expect(one({ packageId: "video" }, { priority: true }).total).toBe(180);
    expect(one({ packageId: "video" }, { priority: true, secondShooter: true }).total).toBe(340);
  });

  test("the other priority rule is one switch away: half of the second photographer's photo price", () => {
    expect(priorityAmount("IL", true, "secondShooter")).toBe(65);
    expect(priorityAmount("IL", false, "secondShooter")).toBe(30);
  });

  test.each([
    ["extended with a second round", () => one(gp("extended", { secondRound: true })), 115, 46],
    ["video, second round, priority", () => one(gp("video", { secondRound: true }), { priority: true }), 205, 82],
    ["a normal photo sign-up", () => one({ packageId: "photos" }, { features: ALL_OFF }), 60, 24],
  ])("%s", (_name, make, total, deposit) => {
    const o = make();
    expect(o.total).toBe(total);
    expect(o.deposit).toBe(deposit);
    expect(o.balance).toBe(total - deposit);
  });

  test.each([
    ["IL", "ILS", 90, 36], ["INTL", "USD", 98, 39], ["EU", "EUR", 90, 36], ["UK", "GBP", 83, 33],
  ])("%s: photos with priority in %s, deposit rounded to a whole number", (setName, currency, total, deposit) => {
    const o = one({ packageId: "photos" }, { priority: true, setName, features: ALL_OFF });
    expect([o.currency, o.total, o.deposit]).toEqual([currency, total, deposit]);
  });
});

describe("several days", () => {
  const twoDays = {
    days: [FRI, SAT],
    choices: { [FRI]: gp("photos", { secondRound: true }), [SAT]: { packageId: "video" } },
  };

  test("each day is priced on its own and priority is charged once", () => {
    const o = order({ ...twoDays, secondShooter: true, priority: true });
    expect(o.items.map((i) => i.amount)).toEqual([170, 310]);
    expect([o.total, o.deposit]).toEqual([510, 204]);
  });

  test("class and second round belong to their own day", () => {
    const o = order(twoDays);
    expect(o.items.map((i) => [i.grandPrixClass, i.secondRound])).toEqual([["gp115", true], [null, false]]);
    expect(o.total).toBe(75 + 150);
  });

  test("a day that was unticked leaves nothing behind", () => {
    const o = order({ ...twoDays, days: [SAT] });
    expect(o.items).toHaveLength(1);
    expect(o.total).toBe(150);
  });

  test("scope \"day\": a second photographer chosen per day", () => {
    const o = order({
      days: [FRI, SAT],
      choices: { [FRI]: { packageId: "photos", secondShooter: true }, [SAT]: { packageId: "photos" } },
      rules: { ...REPLACE, scope: "day" },
    });
    expect(o.items.map((i) => [i.secondShooter, i.amount])).toEqual([[true, 130], [false, 60]]);
  });

  test("scope \"order\" ignores a per-day flag", () => {
    const o = one({ packageId: "photos", secondShooter: true });
    expect(o.items[0].secondShooter).toBe(false);
    expect(o.total).toBe(60);
  });
});

describe("nothing stale survives", () => {
  test("Grand Prix unticked: the class and the second round are gone", () => {
    const o = one({ packageId: "photos", grandPrix: false, grandPrixClass: "gp115", secondRound: true });
    expect(o.items[0]).toMatchObject({ grandPrixClass: null, secondRound: false, amount: 60 });
    expect(o.missingClass).toEqual([]);
  });

  test("a second round needs a class, and a chosen Grand Prix without one is reported", () => {
    const o = one({ packageId: "photos", grandPrix: true, secondRound: true });
    expect(o.items[0]).toMatchObject({ grandPrixClass: null, secondRound: false, amount: 60 });
    expect(o.missingClass).toEqual([FRI]);
  });

  test("an unknown class id is not a class", () => {
    expect(one(gp("photos", { grandPrixClass: "gp999" })).items[0].grandPrixClass).toBeNull();
  });

  test("a second round without a package costs and stores nothing", () => {
    const o = one(gp("", { secondRound: true }));
    expect(o.items[0]).toMatchObject({ packageId: null, secondRound: false, amount: 0 });
  });

  test("features switched off ignore every leftover choice", () => {
    const o = one(gp("photos", { secondRound: true, secondShooter: true }), { features: ALL_OFF, secondShooter: true });
    expect(o.items[0]).toMatchObject({ grandPrixClass: null, secondRound: false, secondShooter: false, amount: 60 });
    expect(o.missingClass).toEqual([]);
  });
});

describe("which add-ons a competition offers", () => {
  test("nothing unless the competition switches it on", () => {
    expect(featuresFor(undefined, "IL")).toEqual(ALL_OFF);
    expect(featuresFor({}, "IL")).toEqual(ALL_OFF);
    expect(featuresFor({ grandPrix: "yes", secondShooter: 1 }, "IL")).toEqual(ALL_OFF);
  });

  test("each switch on its own", () => {
    expect(featuresFor({ grandPrix: true }, "IL")).toEqual({ grandPrix: true, secondRound: true, secondShooter: false });
    expect(featuresFor({ secondShooter: true }, "IL")).toEqual({ grandPrix: false, secondRound: false, secondShooter: true });
  });

  test("a price set with no add-on prices offers neither paid add-on (never a price of zero)", () => {
    expect(featuresFor({ grandPrix: true, secondShooter: true }, "NO-SUCH-SET"))
      .toEqual({ grandPrix: true, secondRound: false, secondShooter: false });
  });
});

describe("the prices printed next to each choice", () => {
  test("match what the order charges", () => {
    expect(packagePrice("IL", "photos", false, "replace")).toBe(60);
    expect(packagePrice("IL", "photos", true, "replace")).toBe(130);
    expect(packagePrice("IL", "photos", true, "add")).toBe(190);
    expect(secondRoundPrice("IL", "video", false, "replace")).toBe(25);
    expect(secondRoundPrice("IL", "photos", true, "replace")).toBe(40);
    expect(secondRoundPrice("IL", "photos", true, "add")).toBe(55);
  });

  test("a package with no second round, or none chosen, has no second-round price", () => {
    expect(secondRoundPrice("IL", null, false, "replace")).toBeNull();
    expect(secondRoundPrice("IL", "priority", false, "replace")).toBeNull();
  });
});

describe("what is stored on the registration", () => {
  test("a normal sign-up stores nothing new", () => {
    const o = one(gp("photos", { secondRound: true }), { features: ALL_OFF, secondShooter: true });
    expect(registrationFields(o)).toEqual({ fields: {}, dayExtras: [] });
  });

  test("a feature competition with nothing ticked stores only the money", () => {
    expect(registrationFields(one({ packageId: "photos" }))).toEqual({
      fields: { totalAmount: 60, depositAmount: 24, currency: "ILS" }, dayExtras: [],
    });
  });

  test("one day: class, second round and second photographer", () => {
    const o = one(gp("photos", { secondRound: true }), { secondShooter: true });
    expect(registrationFields(o)).toEqual({
      fields: {
        grandPrixClass: "gp115", secondRound: true,
        secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["photos"] },
        totalAmount: 170, depositAmount: 68, currency: "ILS",
      },
      dayExtras: [],
    });
  });

  test("several days: class and second round go on their day, and only where chosen", () => {
    const o = order({
      days: [FRI, SAT],
      choices: { [FRI]: gp("photos", { secondRound: true }), [SAT]: { packageId: "video" } },
      secondShooter: true,
    });
    expect(registrationFields(o)).toEqual({
      fields: {
        secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["photos", "video"] },
        totalAmount: 480, depositAmount: 192, currency: "ILS",
      },
      dayExtras: [
        { packageId: "photos", grandPrixClass: "gp115", secondRound: true },
        { packageId: "video" },
      ],
    });
  });

  test("scope \"day\": the day says it has a second photographer", () => {
    const o = order({
      days: [FRI, SAT],
      choices: { [FRI]: { packageId: "photos", secondShooter: true }, [SAT]: { packageId: "video" } },
      rules: { ...REPLACE, scope: "day" },
    });
    expect(registrationFields(o).dayExtras).toEqual([
      { packageId: "photos", secondShooter: true }, { packageId: "video" },
    ]);
    expect(registrationFields(o).fields.secondShooter.packageIds).toEqual(["photos"]);
  });
});
