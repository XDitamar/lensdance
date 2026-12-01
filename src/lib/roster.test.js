/**
 * @jest-environment node
 */
// Alina's roster file (api/_lib/roster.js) and the Telegram words that go with it.
const JSZip = require("jszip");
const { buildRosterXlsx, expandRows, PACKAGE_LABELS, GRAND_PRIX_LABELS } = require("../../api/_lib/roster");
const { buildCompetitionFile } = require("../../api/_lib/rosterData");
const he = require("../locales/he.json");
const { GRAND_PRIX_CLASSES } = require("../config/grandPrix");
const { SECOND_SHOOTER_PACKAGE_IDS } = require("../config/pricing");
const { REGULAR_PACKAGE_IDS } = require("./signupOrder");

const FRI = "יום שישי · 2026-12-04";
const SAT = "יום שבת · 2026-12-05";

/* Two sign-ups as they were stored before Grand Prix and the second photographer. */
const OLD = [
  {
    riderName: "רוכבת אחת", horseName: "סוס", classEntry: "מקצה 3, מספר כניסה 12", contact: "050",
    day: "יום שישי", days: [FRI], packages: ["photos", "priority"], dayPackages: [],
    publishPermission: "yes", receiptWanted: "no", userEmail: "a@x.com", depositPaid: true,
  },
  {
    riderName: "רוכב שני", horseName: "סוסה", classEntry: "4", contact: "052",
    day: "יום שישי + יום שבת", days: [FRI, SAT], packages: ["photos", "video"],
    dayPackages: [{ day: "יום שישי", package: "תמונות — 60 ₪" }, { day: "יום שבת", package: "סרטון — 150 ₪" }],
  },
];

/* One of each new shape. */
const NEW_ONE_DAY = {
  riderName: "גרנד", horseName: "ברק", classEntry: "27", days: [SAT], day: "יום שבת",
  packages: ["short_extended", "priority"], dayPackages: [],
  grandPrixClass: "gp115", secondRound: true,
  secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["short_extended"] },
};
const NEW_TWO_DAYS = {
  riderName: "יומיים", horseName: "רוח", classEntry: "מספר 5", days: [FRI, SAT], day: "יום שישי + יום שבת",
  packages: ["photos", "video"],
  dayPackages: [
    { day: "יום שישי", package: "Photos — 60 ₪", packageId: "photos", grandPrixClass: "gp85" },
    { day: "יום שבת", package: "Video — 150 ₪", packageId: "video", grandPrixClass: "gp100", secondRound: true },
  ],
};

const sheets = async (registrations) => {
  const zip = await JSZip.loadAsync(await buildRosterXlsx({ title: "גביע", dateText: "" }, expandRows(registrations)));
  const names = Object.keys(zip.files).filter((n) => /sheet\d+\.xml$/.test(n)).sort();
  return Promise.all(names.map((n) => zip.file(n).async("string")));
};
/** The text of every cell, row by row. */
const grid = (xml) => [...xml.matchAll(/<row r="(\d+)"[^>]*>(.*?)<\/row>/g)].map(([, , cells]) =>
  [...cells.matchAll(/<c r="[A-Z]+\d+"[^>]*?(?:\/>|>.*?<\/c>)/g)].map(([c]) => (/<t[^>]*>(.*?)<\/t>/.exec(c) || [])[1] || ""));
const OLD_HEADERS = ["#", "מס' עלייה", "מקצה", "רוכב/ת", "סוס", "חבילה", "מקדמה", "טלפון", "אימייל", "פרסום", "קבלה", "הערות", "צולם ✓"];

describe("sign-ups from before", () => {
  test("produce exactly the sheets they produced before", async () => {
    expect(await sheets(OLD)).toMatchSnapshot();
  });
});

describe("package names", () => {
  test("every package that can be ordered has a name, never its raw id", () => {
    for (const id of [...REGULAR_PACKAGE_IDS, ...SECOND_SHOOTER_PACKAGE_IDS, "priority"]) {
      expect(PACKAGE_LABELS[id]).toBeTruthy();
    }
    const [row] = expandRows([{ riderName: "x", days: [FRI], packages: ["extended"] }]);
    expect(row.pack).toBe(PACKAGE_LABELS.extended);
    expect(expandRows([{ riderName: "x", days: [FRI], packages: ["obstacle"] }])[0].pack).toBe(PACKAGE_LABELS.obstacle);
  });

  test("the short video is 25 seconds everywhere; the single fence stays 15", () => {
    expect(PACKAGE_LABELS.short).toBe("סרטון קצר (עד 25 שניות)");
    for (const lang of ["he", "en", "ru", "ar"]) {
      const { packages, shortVideo, obstacleVideo } = require(`../locales/${lang}.json`).pricing;
      for (const text of [packages.short, shortVideo.extra, shortVideo.sub, shortVideo.includes[0]]) {
        expect(`${lang}: ${text}`).toMatch(/25/);
        expect(text).not.toMatch(/15/);
      }
      for (const text of [obstacleVideo.sub, obstacleVideo.includes[0]]) expect(text).toMatch(/15/);
    }
  });

  test("the Grand Prix names are the form's Hebrew ones", () => {
    expect(GRAND_PRIX_LABELS).toEqual(he.competition.grandPrix.classes);
    expect(Object.keys(GRAND_PRIX_LABELS)).toEqual(GRAND_PRIX_CLASSES);
  });
});

describe("Grand Prix and second photographer rows", () => {
  test("one day: the class with what the rider typed, the entry number, both marks", () => {
    const [row] = expandRows([NEW_ONE_DAY]);
    expect(row).toMatchObject({
      cls: `${GRAND_PRIX_LABELS.gp115} · 27`, number: null, secondRound: true, secondShooter: true,
      pack: `${PACKAGE_LABELS.short_extended} + ${PACKAGE_LABELS.priority}`,
    });
  });

  test("several days: each row carries its own day's class and second round", () => {
    const rows = expandRows([NEW_TWO_DAYS]);
    expect(rows.map((r) => [r.day, r.cls, r.secondRound, r.secondShooter, r.number])).toEqual([
      ["יום שישי", `${GRAND_PRIX_LABELS.gp85} · מספר 5`, false, false, 5],
      ["יום שבת", `${GRAND_PRIX_LABELS.gp100} · מספר 5`, true, false, 5],
    ]);
    expect(rows.map((r) => r.pack)).toEqual([PACKAGE_LABELS.photos, PACKAGE_LABELS.video]);
  });

  test("second photographer chosen once covers every day; chosen per day, only those days", () => {
    const ss = { priceList: "IL", packageIds: ["photos"] };
    expect(expandRows([{ ...NEW_TWO_DAYS, secondShooter: ss }]).map((r) => r.secondShooter)).toEqual([true, true]);
    const perDay = {
      ...NEW_TWO_DAYS, secondShooter: ss,
      dayPackages: [{ ...NEW_TWO_DAYS.dayPackages[0], secondShooter: true }, NEW_TWO_DAYS.dayPackages[1]],
    };
    expect(expandRows([perDay]).map((r) => r.secondShooter)).toEqual([true, false]);
  });

  test("a number in the class name is never read as the entry number", () => {
    expect(expandRows([{ ...NEW_ONE_DAY, classEntry: "" }])[0].number).toBeNull();
    expect(expandRows([{ ...NEW_ONE_DAY, classEntry: "מקצה 3 + 12" }])[0].number).toBe(12);
  });

  test("a lone number is not an entry number, on a Grand Prix row or any other", () => {
    expect(expandRows([NEW_ONE_DAY])[0].number).toBeNull();
    expect(expandRows([{ ...NEW_ONE_DAY, grandPrixClass: undefined }])[0].number).toBeNull();
    expect(expandRows([{ ...NEW_ONE_DAY, classEntry: "מספר כניסה 27" }])[0].number).toBe(27);
  });

  test("the two columns appear when a row needs them, before the tick-off column", async () => {
    const [xml] = await sheets([NEW_ONE_DAY, { ...OLD[0], days: [SAT] }]);
    const rows = grid(xml);
    const header = rows[2];
    expect(header).toEqual([...OLD_HEADERS.slice(0, 12), "סיבוב שני", "שני צלמים (שתי זוויות)", OLD_HEADERS[12]]);
    const byRider = Object.fromEntries(rows.slice(3).map((r) => [r[3], [r[12], r[13]]]));
    expect(byRider).toEqual({ "גרנד": ["כן", "כן"], "רוכבת אחת": ["", ""] });
    expect(xml).toContain('<autoFilter ref="A4:O6"/>');
  });

  test("Alina reads the same words on the admin list as in the file", () => {
    expect(he.registrations.secondShooter).toBe("שני צלמים (שתי זוויות)");
    expect(he.myComps.secondShooter).toBe("שני צלמים (שתי זוויות)");
  });

  test("a column nobody needs is left out", async () => {
    const [xml] = await sheets([{ ...NEW_ONE_DAY, secondShooter: undefined }]);
    expect(grid(xml)[2]).toContain("סיבוב שני");
    expect(grid(xml)[2]).not.toContain("שני צלמים (שתי זוויות)");
  });

  test("every day's sheet has the same columns", async () => {
    const [fri, sat] = await sheets([NEW_TWO_DAYS]);
    expect(grid(fri)[2]).toEqual(grid(sat)[2]);
  });
});

describe("the Telegram words", () => {
  const comp = { id: "c1", name: "גביע", startDate: "2026-12-04", endDate: "2026-12-05" };

  test("count the second rounds and second photographers", async () => {
    const { caption } = await buildCompetitionFile(comp, [NEW_ONE_DAY, NEW_TWO_DAYS]);
    expect(caption).toContain("🔁 2 עם סיבוב שני");
    expect(caption).toContain("📸 1 עם שני צלמים (שתי זוויות)");
  });

  test("say nothing about them when there are none", async () => {
    const { caption } = await buildCompetitionFile(comp, OLD);
    expect(caption).not.toMatch(/סיבוב שני|שני צלמים/);
    expect(caption.split("\n")).toHaveLength(3);
  });
});
