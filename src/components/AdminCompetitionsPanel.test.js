// The two switches on a competition: Grand Prix and second photographer.
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import AdminCompetitionsPanel from "./AdminCompetitionsPanel";
import { createCompetition, updateCompetition } from "../lib/competitions";

jest.mock("../lib/competitions", () => ({
  ANY_COUNTRY: "ALL",
  COMPETITION_COUNTRIES: [{ code: "IL", name: "Israel" }],
  countryName: (c) => c,
  createCompetition: jest.fn(),
  updateCompetition: jest.fn(),
  deleteCompetition: jest.fn(),
  formatRange: () => "",
  hasEnded: (c) => !!c.past,
}));

const comps = [
  { id: "next", name: "Winter Cup", country: "IL", grandPrix: true },
  { id: "old", name: "Spring Cup", country: "IL", past: true },
];

const show = async (onChanged = jest.fn()) => {
  await i18n.changeLanguage("en");
  render(<AdminCompetitionsPanel competitions={comps} onChanged={onChanged} />);
  return onChanged;
};

beforeEach(() => {
  createCompetition.mockResolvedValue({});
  updateCompetition.mockResolvedValue();
});

test("an upcoming competition shows its switches, off unless the record says true", async () => {
  await show();
  expect(screen.getByRole("checkbox", { name: "Grand Prix — Winter Cup" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Two photographers (two angles) — Winter Cup" })).not.toBeChecked();
});

test("a finished competition has no switches", async () => {
  await show();
  expect(screen.queryByRole("checkbox", { name: /Spring Cup/ })).toBeNull();
});

test("ticking a switch updates that switch only, then reloads", async () => {
  const onChanged = await show();
  fireEvent.click(screen.getByRole("checkbox", { name: "Two photographers (two angles) — Winter Cup" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(updateCompetition.mock.calls).toEqual([["next", { secondShooter: true }]]);
});

test("a failed update is said out loud", async () => {
  updateCompetition.mockRejectedValue({ code: "permission-denied" });
  await show();
  fireEvent.click(screen.getByRole("checkbox", { name: "Grand Prix — Winter Cup" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("permission-denied");
});

test("a new competition is sent with the switches chosen on the form", async () => {
  await show();
  fireEvent.click(screen.getByRole("button", { name: "+ New" }));
  fireEvent.change(screen.getByLabelText("Competition name"), { target: { value: "Cup" } });
  fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2026-12-04" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Grand Prix" }));
  fireEvent.click(screen.getByRole("button", { name: "Create competition" }));
  await waitFor(() => expect(createCompetition).toHaveBeenCalled());
  expect(createCompetition.mock.calls[0][0]).toMatchObject({ name: "Cup", grandPrix: true, secondShooter: false });
});
