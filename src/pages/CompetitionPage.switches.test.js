// Each switch in src/config/pricing.js is meant to be a one-line change. Here
// every one is flipped away from its default and the real form is driven.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../i18n";
import CompetitionPage from "./CompetitionPage";

jest.mock("../config/pricing", () => {
  const real = jest.requireActual("../config/pricing");
  const kinds = { ...real.SECOND_ROUND_KIND };
  delete kinds.obstacle;
  return {
    ...real,
    SECOND_SHOOTER_MODE: "add",
    SECOND_SHOOTER_SCOPE: "day",
    SECOND_SHOOTER_PRIORITY: "secondShooter",
    SECOND_ROUND_KIND: kinds,
  };
});
jest.mock("../firebase", () => ({ db: {}, auth: {}, app: {} }));
jest.mock("firebase/firestore", () => ({
  addDoc: jest.fn(), collection: jest.fn(), deleteDoc: jest.fn(), doc: jest.fn(),
  getDoc: jest.fn(), getDocs: jest.fn(), orderBy: jest.fn(), query: jest.fn(),
  serverTimestamp: jest.fn(), setDoc: jest.fn(), updateDoc: jest.fn(), where: jest.fn(),
}));
jest.mock("react-firebase-hooks/auth", () => {
  const user = { uid: "u1", email: "rider@x.com", displayName: "Rider" };
  return { useAuthState: () => [user, false] };
}, { virtual: true });
jest.mock("../lib/priority", () => ({
  PRIORITY_FULL: "priority-full", PRIORITY_PACKAGE_ID: "priority",
  claimPrioritySlot: jest.fn(), watchPrioritySlots: () => () => {},
}));
jest.mock("../lib/notify", () => ({ notifyNewRegistration: jest.fn() }));
jest.mock("../components/PrizeCodeApply", () => () => null);
jest.mock("../components/ReferralApply", () => () => null);

const { addDoc, collection, getDoc, getDocs, query } = require("firebase/firestore");

const event = {
  id: "b", name: "Both", country: "IL", startDate: "2099-05-01", endDate: "2099-05-02",
  grandPrix: true, secondShooter: true,
};

beforeEach(async () => {
  window.localStorage.setItem("ld_country_override", "IL");
  window.scrollTo = () => {};
  collection.mockImplementation((_db, name) => name);
  query.mockImplementation((name) => name);
  getDoc.mockResolvedValue({ exists: () => false });
  getDocs.mockImplementation(async (name) => ({
    docs: (name === "competitions" ? [event] : []).map((c) => ({ id: c.id, data: () => c })),
  }));
  addDoc.mockResolvedValue({ id: "r1" });
  await i18n.changeLanguage("en");
  render(<MemoryRouter><CompetitionPage /></MemoryRouter>);
  await act(async () => {});
  fireEvent.click(await screen.findByRole("checkbox", { name: "I have read the terms" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "I accept the terms" }));
  fireEvent.click(screen.getByRole("button", { name: /Continue to the sign-up form/ }));
  await screen.findByText("Which days are you competing? *");
});

const pickDays = (n) => screen.getAllByRole("checkbox", { name: /May/ })
  .filter((box) => !/Grand Prix/.test(box.parentElement.textContent)).slice(0, n)
  .forEach((box) => fireEvent.click(box));
const radio = (name, index = 0) => fireEvent.click(screen.getAllByRole("radio", { name })[index]);
const shooters = () => screen.getAllByRole("checkbox", { name: "I want two photographers: two camera angles" });

test("scope \"day\", mode \"add\" and the scaled priority all work together", async () => {
  pickDays(2);
  expect(shooters()).toHaveLength(2);
  fireEvent.click(shooters()[0]);
  radio("Photos, standard package — 190 ₪"); // 130 + the regular 60
  radio(/^Video — 150/); // the second day keeps the regular list
  radio("Yes, add priority delivery");
  expect(screen.getByText(/Priority delivery — 65 ₪/)).toBeInTheDocument();
  expect(screen.getByTestId("summary-total")).toHaveTextContent("405 ₪");

  fireEvent.change(screen.getByPlaceholderText("First and last name"), { target: { value: "Dana" } });
  fireEvent.change(screen.getByPlaceholderText(/horse.s name/i), { target: { value: "Comet" } });
  fireEvent.change(screen.getByPlaceholderText(/Phone/), { target: { value: "050" } });
  radio("No");
  fireEvent.click(screen.getByRole("checkbox", { name: "Yes, I approve publishing" }));
  fireEvent.click(screen.getByRole("button", { name: /Send sign-up/ }));
  await waitFor(() => expect(addDoc).toHaveBeenCalled());
  const record = addDoc.mock.calls[0][1];
  expect(record.secondShooter).toMatchObject({ mode: "add", packageIds: ["photos"] });
  expect(record.dayPackages[0]).toMatchObject({ packageId: "photos", secondShooter: true });
  expect(record.dayPackages[1]).not.toHaveProperty("secondShooter");
  expect(record.totalAmount).toBe(405);
});

test("a package taken out of SECOND_ROUND_KIND is offered no second round", () => {
  pickDays(1);
  fireEvent.click(screen.getByRole("checkbox", { name: "Grand Prix" }));
  radio(/^One fence/);
  expect(screen.queryByRole("checkbox", { name: "Add photography of the second round" })).toBeNull();
  expect(screen.queryByText("The price appears once you choose a package.")).toBeNull();
});
