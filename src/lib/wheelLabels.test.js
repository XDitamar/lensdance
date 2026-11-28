// The wheel's labels: how a short prize name is laid out on a slice, in every
// language the site is written in.
import { ONE_ROW_MAX, isolateRow, labelRows, rowOffsets } from "./wheelLabels";
import { PRIZES } from "../config/prizes";

const locales = {
  en: require("../locales/en.json"),
  he: require("../locales/he.json"),
  ru: require("../locales/ru.json"),
  ar: require("../locales/ar.json"),
};
const shortOf = (lang, id) => locales[lang].prize.items[id].short;

test("a label of up to 14 characters is one row", () => {
  expect(ONE_ROW_MAX).toBe(14);
  expect(labelRows("3 competitions")).toEqual(["3 competitions"]);
  expect(labelRows("קבוצה מנצחת")).toEqual(["קבוצה מנצחת"]);
});

test("a longer label is split between words, as evenly as the words allow", () => {
  expect(labelRows("Быстрая доставка")).toEqual(["Быстрая", "доставка"]);
  expect(labelRows("one two three four")).toEqual(["one two", "three four"]);
});

test("a long single word is never cut", () => {
  expect(labelRows("Supercalifragilistic")).toEqual(["Supercalifragilistic"]);
});

test("in every language no word or number is cut and nothing is lost", () => {
  for (const lang of Object.keys(locales)) {
    for (const { id } of PRIZES) {
      const label = shortOf(lang, id);
      const rows = labelRows(label);
      expect(rows.join(" ")).toBe(label);
      expect(rows.length).toBeLessThanOrEqual(2);
      for (const row of rows) expect(row.length).toBeLessThanOrEqual(ONE_ROW_MAX);
    }
  }
});

test("only the three long Russian names take two rows", () => {
  const split = [];
  for (const lang of Object.keys(locales)) {
    for (const { id } of PRIZES) {
      if (labelRows(shortOf(lang, id)).length > 1) split.push(`${lang}:${id}`);
    }
  }
  expect(split).toEqual(["ru:fast-delivery", "ru:pack-gift", "ru:team"]);
});

test("the Hebrew team label reads exactly 'קבוצה מנצחת'", () => {
  expect(shortOf("he", "team")).toBe("קבוצה מנצחת");
});

test("a right-to-left row is wrapped in a bidi isolate; a left-to-right row is untouched", () => {
  expect(isolateRow("10% הנחה", true)).toBe("⁧10% הנחה⁩");
  expect(isolateRow("10% off", false)).toBe("10% off");
});

test("rows are stacked in reading order, centred on the slice", () => {
  expect(rowOffsets(1, 10)).toEqual([0]);
  expect(rowOffsets(2, 11)).toEqual([-5.5, 5.5]); // the first row is above the second
});
