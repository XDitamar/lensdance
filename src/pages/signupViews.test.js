// The two screens that show a sign-up: Alina's list and the rider's
// "my competitions". Firebase is mocked; one old record and one new one.
import React from "react";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../i18n";
import AdminRegistrationsPage from "./AdminRegistrationsPage";
import MyCompetitionsPage from "./MyCompetitionsPage";

jest.mock("../firebase", () => ({ db: {}, auth: {}, app: {} }));
jest.mock("firebase/firestore", () => ({
  collection: jest.fn(), deleteDoc: jest.fn(), doc: jest.fn(), getDoc: jest.fn(), getDocs: jest.fn(),
  orderBy: jest.fn(), query: jest.fn(), serverTimestamp: jest.fn(), updateDoc: jest.fn(), where: jest.fn(),
}));
jest.mock("react-firebase-hooks/auth", () => {
  const user = { uid: "admin", email: "lensdance29@gmail.com" };
  return { useAuthState: () => [user, false] };
}, { virtual: true });
jest.mock("../lib/priority", () => ({ PRIORITY_PACKAGE_ID: "priority", syncPriorityCount: () => Promise.resolve() }));
jest.mock("../lib/rewards", () => ({ grantReferral: jest.fn(), toMillis: () => null }));
jest.mock("../lib/competitions", () => ({
  competitionLabel: (c) => c.name, fetchCompetitions: jest.fn(), fetchMyRegistrations: jest.fn(),
  formatRange: () => "", hasEnded: () => false,
}));
jest.mock("../components/AdminCompetitionsPanel", () => () => null);
jest.mock("../components/PrizeAdminPanel", () => () => null);

const { collection, getDoc, getDocs, query } = require("firebase/firestore");
const { fetchCompetitions, fetchMyRegistrations } = require("../lib/competitions");

const OLD = {
  id: "old", competitionTitle: "Cup", riderName: "Old Rider", horseName: "A", contact: "1",
  day: "Friday", packages: ["photos"], dayPackages: [], publishPermission: "yes",
};
const NEW = {
  id: "new", competitionTitle: "Cup", riderName: "New Rider", horseName: "B", contact: "2",
  day: "Friday + Saturday", packages: ["photos", "video", "priority"], publishPermission: "yes",
  dayPackages: [
    { day: "Friday", package: "Photos for two", packageId: "photos", grandPrixClass: "gp115", secondRound: true },
    { day: "Saturday", package: "Video for two", packageId: "video" },
  ],
  secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["photos", "video"] },
  totalAmount: 510, depositAmount: 204, currency: "ILS",
};

beforeEach(async () => {
  window.localStorage.setItem("ld_country_override", "IL");
  await i18n.changeLanguage("en");
  collection.mockImplementation((_db, name) => name);
  query.mockImplementation((name) => name);
  getDoc.mockResolvedValue({ exists: () => false });
  getDocs.mockImplementation(async (name) => ({
    docs: (name === "registrations" ? [NEW, OLD] : []).map((r) => ({ id: r.id, data: () => r })),
  }));
  fetchCompetitions.mockResolvedValue([]);
  fetchMyRegistrations.mockResolvedValue([NEW, OLD]);
});

const show = async (page) => {
  render(<MemoryRouter>{page}</MemoryRouter>);
  await act(async () => {});
};

test("Alina's list shows the class, the second round, the second photographer and the money", async () => {
  await show(<AdminRegistrationsPage />);
  expect(await screen.findByText("Friday · 1.15 m Junior Grand Prix (U18)")).toBeInTheDocument();
  expect(screen.getByText("Friday · Second round")).toBeInTheDocument();
  expect(screen.getByText("📸 Two photographers (two angles)")).toBeInTheDocument();
  expect(screen.getByText("💰 Total 510 ₪ · Deposit 204 ₪")).toBeInTheDocument();
  expect(screen.getByText("Friday · Photos for two")).toBeInTheDocument();
});

test("an old sign-up on Alina's list gains nothing", async () => {
  getDocs.mockImplementation(async (name) => ({
    docs: (name === "registrations" ? [OLD] : []).map((r) => ({ id: r.id, data: () => r })),
  }));
  await show(<AdminRegistrationsPage />);
  expect(await screen.findByText("Old Rider")).toBeInTheDocument();
  expect(screen.getByText("Photos — 60 ₪ per person")).toBeInTheDocument();
  expect(screen.queryByText(/Two photographers|Second round|Total/)).toBeNull();
});

test("my competitions shows the same for the rider", async () => {
  await show(<MyCompetitionsPage />);
  expect(await screen.findByText("Friday · 1.15 m Junior Grand Prix (U18) · Second round")).toBeInTheDocument();
  expect(screen.getByText("Two photographers (two angles)")).toBeInTheDocument();
  expect(screen.getByText("510 ₪")).toBeInTheDocument();
  expect(screen.getByText("204 ₪")).toBeInTheDocument();
  expect(screen.getByText("Saturday · Video for two")).toBeInTheDocument();
  expect(screen.getByText("Photos — 60 ₪ per person")).toBeInTheDocument(); // the old one, as before
});
