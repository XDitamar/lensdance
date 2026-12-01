// What the sign-up form writes on a registration, with and without the Grand
// Prix and second photographer switches. Firebase itself is mocked; the form,
// the pricing and the money function are the real ones.
import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../i18n";
import CompetitionPage from "./CompetitionPage";
import { notifyNewRegistration } from "../lib/notify";

jest.mock("../firebase", () => ({ db: {}, auth: {}, app: {} }));
jest.mock("firebase/firestore", () => ({
  addDoc: jest.fn(), collection: jest.fn(), deleteDoc: jest.fn(), doc: jest.fn(),
  getDoc: jest.fn(), getDocs: jest.fn(), orderBy: jest.fn(), query: jest.fn(),
  serverTimestamp: jest.fn(), setDoc: jest.fn(), updateDoc: jest.fn(), where: jest.fn(),
}));
jest.mock("react-firebase-hooks/auth", () => {
  // One object, as Firebase hands out: a new one per render would re-read forever.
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

const { addDoc, collection, getDoc, getDocs, query, serverTimestamp } = require("firebase/firestore");

/* Two one-or-two day events far enough ahead to always be "upcoming". */
const comp = (id, name, switches = {}, endDate = "2099-05-02") => ({
  id, name, country: "IL", startDate: "2099-05-01", endDate, ...switches,
});
let competitions = [];

beforeEach(() => {
  window.localStorage.setItem("ld_country_override", "IL");
  window.scrollTo = () => {};
  collection.mockImplementation((_db, name) => name);
  query.mockImplementation((name) => name);
  serverTimestamp.mockReturnValue("now");
  getDoc.mockResolvedValue({ exists: () => false });
  getDocs.mockImplementation(async (name) => ({
    docs: (name === "competitions" ? competitions : []).map((c) => ({ id: c.id, data: () => c })),
  }));
  addDoc.mockResolvedValue({ id: "r1" });
});

const click = (name) => fireEvent.click(screen.getByRole("checkbox", { name }));
const radio = (name, index = 0) => fireEvent.click(screen.getAllByRole("radio", { name })[index]);

async function openForm(list) {
  competitions = list;
  await i18n.changeLanguage("en");
  const view = render(<MemoryRouter><CompetitionPage /></MemoryRouter>);
  // The page reads the title, the events and the rider's sign-ups on arrival.
  await act(async () => {});
  fireEvent.click(await screen.findByRole("checkbox", { name: "I have read the terms" }));
  click("I accept the terms");
  fireEvent.click(screen.getByRole("button", { name: /Continue to the sign-up form/ }));
  // With several events on offer the rest of the form waits for the choice.
  if (list.length > 1) await screen.findByRole("combobox");
  else await screen.findByText("Which days are you competing? *");
  return view;
}
const dayBoxes = () => screen.getAllByRole("checkbox", { name: /May/ });
const pickDays = (n = 1) => dayBoxes().slice(0, n).forEach((box) => fireEvent.click(box));

async function submit() {
  fireEvent.change(screen.getByPlaceholderText("First and last name"), { target: { value: "Dana" } });
  fireEvent.change(screen.getByPlaceholderText(/horse.s name/i), { target: { value: "Comet" } });
  fireEvent.change(screen.getByPlaceholderText(/Phone/), { target: { value: "050-0000000" } });
  radio("No");
  click("Yes, I approve publishing");
  fireEvent.click(screen.getByRole("button", { name: /Send sign-up/ }));
}
async function stored() {
  await submit();
  await waitFor(() => expect(addDoc).toHaveBeenCalled());
  return addDoc.mock.calls[0][1];
}

/* Every key a sign-up carried before this feature. */
const TODAY = [
  "classEntry", "competitionCountry", "competitionId", "competitionTitle", "contact", "day",
  "dayPackages", "days", "horseName", "packages", "publishPermission", "receiptWanted",
  "riderName", "submittedAt", "underAge", "userEmail", "userId", "userName",
];

describe("a competition with both switches off", () => {
  test("shows nothing new", async () => {
    await openForm([comp("a", "Plain Cup")]);
    pickDays(1);
    expect(screen.queryByText(/Grand Prix/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "I want two photographers: two camera angles" })).toBeNull();
    expect(screen.queryByText("Order summary")).toBeNull();
  });

  test("a one-day sign-up stores exactly what it stored before", async () => {
    await openForm([comp("a", "Plain Cup")]);
    pickDays(1);
    radio(/^Photos/);
    const record = await stored();
    expect(Object.keys(record).sort()).toEqual(TODAY);
    expect(record).toMatchObject({ packages: ["photos"], dayPackages: [], competitionTitle: "Plain Cup" });
  });

  test("a two-day sign-up keeps {day, package} and nothing else per day", async () => {
    await openForm([comp("a", "Plain Cup")]);
    pickDays(2);
    radio(/^Photos/, 0);
    radio(/^Video/, 1);
    const record = await stored();
    expect(Object.keys(record).sort()).toEqual(TODAY);
    expect(record.packages).toEqual(["photos", "video"]);
    expect(record.dayPackages.map((d) => Object.keys(d).sort())).toEqual([["day", "package"], ["day", "package"]]);
  });
});

describe("Grand Prix", () => {
  const gpComp = () => [comp("g", "GP Cup", { grandPrix: true })];

  test("class, second round and the money are stored", async () => {
    await openForm(gpComp());
    pickDays(1);
    click("Grand Prix");
    radio("1.15 m Junior Grand Prix (U18)");
    click("Add photography of the second round");
    radio(/^Photos/);
    expect(screen.getByTestId("summary-total")).toHaveTextContent("75 ₪");
    expect(screen.getByTestId("summary-deposit")).toHaveTextContent("30 ₪");
    const record = await stored();
    expect(record).toMatchObject({
      grandPrixClass: "gp115", secondRound: true, totalAmount: 75, depositAmount: 30, currency: "ILS",
    });
    expect(record).not.toHaveProperty("secondShooter");
  });

  test("the second round's price is announced with its tick", async () => {
    await openForm(gpComp());
    pickDays(2);
    radio(/^Video/, 1);
    fireEvent.click(screen.getAllByRole("checkbox", { name: /^Grand Prix on/ })[1]);
    expect(screen.getByRole("checkbox", { name: "Add photography of the second round" }))
      .toHaveAccessibleDescription("Adds 25 ₪");
  });

  test("unticking Grand Prix leaves nothing of the class or the second round", async () => {
    await openForm(gpComp());
    pickDays(1);
    radio(/^Photos/);
    click("Grand Prix");
    radio("1.25 m Grand Prix Challenge");
    click("Add photography of the second round");
    click("Grand Prix");
    expect(screen.getByTestId("summary-total")).toHaveTextContent("60 ₪");
    // ticking it again starts clean
    click("Grand Prix");
    expect(screen.getByRole("radio", { name: "1.25 m Grand Prix Challenge" })).not.toBeChecked();
    click("Grand Prix");
    const record = await stored();
    expect(record).not.toHaveProperty("grandPrixClass");
    expect(record).not.toHaveProperty("secondRound");
    expect(record.totalAmount).toBe(60);
  });

  test("Grand Prix without a class cannot be sent", async () => {
    await openForm(gpComp());
    pickDays(1);
    radio(/^Photos/);
    click("Grand Prix");
    await submit();
    expect(await screen.findByText("Choose a Grand Prix class, or untick Grand Prix.")).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });

  test("two days: each keeps its own class and second round", async () => {
    await openForm(gpComp());
    pickDays(2);
    radio(/^Photos/, 0);
    radio(/^Video/, 1);
    fireEvent.click(screen.getAllByRole("checkbox", { name: /^Grand Prix on/ })[1]);
    radio("1.00 m Children Grand Prix (U14)");
    click("Add photography of the second round");
    const record = await stored();
    expect(record.dayPackages[0]).not.toHaveProperty("grandPrixClass");
    expect(record.dayPackages[1]).toMatchObject({ packageId: "video", grandPrixClass: "gp100", secondRound: true });
    expect(record.totalAmount).toBe(60 + 150 + 25);
    expect(record).not.toHaveProperty("grandPrixClass");
  });

  test("switching to a competition without it drops every Grand Prix choice", async () => {
    await openForm([comp("g", "GP Cup", { grandPrix: true }), comp("a", "Plain Cup")]);
    const picker = screen.getByRole("combobox");
    fireEvent.change(picker, { target: { value: "g" } });
    pickDays(1);
    radio(/^Photos/);
    click("Grand Prix");
    radio("85 cm Children Grand Prix (U12)");
    fireEvent.change(picker, { target: { value: "a" } });
    pickDays(1);
    const record = await stored();
    expect(Object.keys(record).sort()).toEqual(TODAY);
  });
});

describe("second photographer", () => {
  const ssComp = () => [comp("s", "Two Cameras", { secondShooter: true })];
  const box = "I want two photographers: two camera angles";

  test("swaps in its own price list", async () => {
    await openForm(ssComp());
    pickDays(1);
    expect(screen.queryByRole("radio", { name: /Short video \+ extended photos/ })).toBeNull();
    click(box);
    expect(screen.getByRole("radio", { name: "Photos, standard package — 130 ₪" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Short video + extended photos — 370 ₪" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^One fence/ })).toBeNull();
  });

  test("is explained: one line under the tick, then the note and the regular contents under \"what's included\"", async () => {
    await openForm(ssComp());
    pickDays(1);
    expect(screen.getByText("Two photographers shoot the ride from two different angles.")).toBeInTheDocument();
    /* Each "?" in turn, and the lines it opens. The regular list is photos,
       video, extended, short, one fence. */
    const opened = () => screen.getAllByRole("button", { name: "What's included" }).map((button) => {
      fireEvent.click(button);
      return screen.getAllByRole("listitem").map((li) => li.textContent.replace(/^·\s*/, "").trim());
    });
    const [photos, video, extended, short] = opened();
    expect(photos.length).toBeGreaterThan(3);
    expect(photos.join("|")).toMatch(/30 ₪.*horse|horse.*30 ₪/i);
    click(box);
    const expected = [
      ["Same contents as the standard package, shot from two angles", ...photos],
      ["Same contents as the extended package, shot from two angles", ...extended],
      ["Same contents as the short video and the extended package, shot from two angles",
        ...new Set([...short, ...extended])],
      ["Same contents as the video package, shot from two angles", ...video],
    ];
    expect(opened()).toEqual(expected);
    radio("Long video — 310 ₪");
    expect(within(screen.getByRole("group", { name: "Order summary" })).getByText("Two photographers (two angles)")).toBeInTheDocument();
  });

  test("is asked for each day on its own: list, stored days, total, deposit and alert follow", async () => {
    await openForm(ssComp());
    pickDays(2);
    const boxes = screen.getAllByRole("checkbox", { name: box });
    expect(boxes).toHaveLength(2);
    fireEvent.click(boxes[0]);
    // Only the first day's list changed.
    expect(screen.getAllByRole("radio", { name: "Photos, standard package — 130 ₪" })).toHaveLength(1);
    expect(screen.getAllByRole("radio", { name: /^Photos — 60 ₪/ })).toHaveLength(1);
    radio("Photos, standard package — 130 ₪");
    radio(/^Video — 150/);
    expect(screen.getByTestId("summary-total")).toHaveTextContent("280 ₪");
    expect(screen.getByTestId("summary-deposit")).toHaveTextContent("112 ₪");
    const record = await stored();
    expect(record.dayPackages[0]).toMatchObject({ packageId: "photos", secondShooter: true });
    expect(record.dayPackages[1]).not.toHaveProperty("secondShooter");
    expect(record.secondShooter.packageIds).toEqual(["photos"]);
    expect([record.totalAmount, record.depositAmount]).toEqual([280, 112]);
    const alert = notifyNewRegistration.mock.calls[0][0];
    expect(alert.secondShooter).toBe(true);
    expect(alert.secondShooterDays).toEqual([record.dayPackages[0].day]);
  });

  test("unticking a day takes its two photographers with it", async () => {
    await openForm(ssComp());
    pickDays(1);
    click(box);
    pickDays(1); // untick the day
    pickDays(1); // and tick it again
    expect(screen.getByRole("checkbox", { name: box })).not.toBeChecked();
  });

  test("is stored with its price list, and priority stays +30", async () => {
    await openForm(ssComp());
    pickDays(1);
    click(box);
    radio("Long video — 310 ₪");
    radio("Yes, add priority delivery");
    const record = await stored();
    expect(record).toMatchObject({
      packages: ["video", "priority"],
      secondShooter: { priceList: "IL", currency: "ILS", mode: "replace", packageIds: ["video"] },
      totalAmount: 340, depositAmount: 136,
    });
  });

  test("unticking it clears a package that only its list has", async () => {
    await openForm(ssComp());
    pickDays(1);
    click(box);
    radio("Short video + extended photos — 370 ₪");
    click(box);
    await submit();
    expect(await screen.findByText("Please choose at least one package.")).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });

  test("its package does not follow the rider to another competition", async () => {
    await openForm([comp("s", "Two Cameras", { secondShooter: true }), comp("a", "Plain Cup")]);
    const picker = screen.getByRole("combobox");
    fireEvent.change(picker, { target: { value: "s" } });
    pickDays(1);
    click(box);
    radio("Short video + extended photos — 370 ₪");
    fireEvent.change(picker, { target: { value: "a" } });
    pickDays(1);
    await submit();
    expect(await screen.findByText("Please choose at least one package.")).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });

  test("Alina's alert says who has a second photographer, and what it comes to", async () => {
    await openForm(ssComp());
    pickDays(1);
    click(box);
    radio("Long video — 310 ₪");
    await stored();
    expect(notifyNewRegistration.mock.calls[0][0]).toMatchObject({
      packages: ["Long video — 310 ₪"], secondShooter: true, grandPrix: [], total: "Total 310 ₪ · Deposit 124 ₪",
    });
    // One day: nothing to say about which.
    expect(notifyNewRegistration.mock.calls[0][0]).not.toHaveProperty("secondShooterDays");
  });

  test("a normal sign-up sends the alert it always sent", async () => {
    await openForm([comp("a", "Plain Cup")]);
    pickDays(1);
    radio(/^Photos/);
    await stored();
    expect(Object.keys(notifyNewRegistration.mock.calls[0][0]).sort()).toEqual(
      ["classEntry", "competition", "contact", "day", "horse", "packages", "prizeCode", "rider"]);
  });

  test("the summary lists each day and the total", async () => {
    await openForm(ssComp());
    pickDays(2);
    screen.getAllByRole("checkbox", { name: box }).forEach((tick) => fireEvent.click(tick));
    radio("Photos, standard package — 130 ₪", 0);
    radio("Long video — 310 ₪", 1);
    const summary = screen.getByRole("group", { name: "Order summary" });
    expect(within(summary).getByTestId("summary-total")).toHaveTextContent("440 ₪");
    expect(within(summary).getByTestId("summary-deposit")).toHaveTextContent("176 ₪");
    expect(within(summary).getByTestId("summary-balance")).toHaveTextContent("264 ₪");
  });
});
