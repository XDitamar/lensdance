// Safari applies the bidi algorithm across everything inside one SVG <text>, so
// two rows sharing a <text> (as <tspan>s) come out with words and letters moved
// between the rows. Each row must be its own <text>.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "../i18n";
import PrizeWheel from "./PrizeWheel";

jest.mock("../lib/rewards", () => ({ WHEEL: require("../config/prizes").PRIZES }));

const render = async (lang) => {
  await i18n.changeLanguage(lang);
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<PrizeWheel />);
  return [...host.querySelectorAll("svg.prize-wheel text")];
};

test("no label shares a <text> between rows", async () => {
  const texts = await render("ru");
  expect(texts.length).toBe(14); // 11 labels, 3 of them on two rows
  for (const el of texts) expect(el.querySelector("tspan")).toBeNull();
});

test("Hebrew rows are isolated right-to-left, with no letter spacing", async () => {
  const texts = await render("he");
  expect(texts.length).toBe(11);
  for (const el of texts) {
    expect(el.textContent.startsWith("⁧")).toBe(true);
    expect(el.textContent.endsWith("⁩")).toBe(true);
    expect(el.getAttribute("direction")).toBe("rtl");
    expect(el.hasAttribute("letter-spacing")).toBe(false);
  }
  expect(texts.map((el) => el.textContent)).toContain("⁧קבוצה מנצחת⁩");
});
