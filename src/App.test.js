// The routes in App.js. Pages and floating widgets are stand-ins (they talk to
// Firebase); what is tested is which page each address opens.
import React from "react";
import { MemoryRouter } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import App from "./App";

jest.mock("./lib/galleryCache", () => ({ getMainGalleryItems: () => Promise.resolve([]) }));
jest.mock("./components/ProtectedRoute", () => ({
  ProtectedRoute: ({ children }) => ["signed-in only: ", children],
  AdminRoute: ({ children }) => ["admin only: ", children],
}));
jest.mock("./components/MaintenanceGate", () => ({ children }) => children);
jest.mock("./components/Header", () => () => null);
jest.mock("./components/GoogleTranslateLoader", () => () => null);
jest.mock("./components/AutoLanguage", () => () => null);
jest.mock("./components/FloatingTranslateButton", () => () => null);
jest.mock("./components/FloatingWhatsApp", () => () => null);
jest.mock("./components/AccessibilityWidget", () => () => null);
jest.mock("./components/AdminCountryButton", () => () => null);
jest.mock("./components/WheelWaitingPopup", () => () => null);
jest.mock("./pages/HomePage", () => () => "home page");
jest.mock("./pages/ContactPage", () => () => null);
jest.mock("./pages/GalleryPage", () => () => null);
jest.mock("./pages/MePage", () => () => null);
jest.mock("./pages/LoginPage", () => () => null);
jest.mock("./pages/SignupPage", () => () => null);
jest.mock("./pages/AdminPage", () => () => null);
jest.mock("./pages/ChangePasswordPage", () => () => null);
jest.mock("./pages/PricingPage", () => () => null);
jest.mock("./pages/FaqPage", () => () => null);
jest.mock("./pages/SessionBookingPage", () => () => null);
jest.mock("./pages/MyCompetitionsPage", () => () => null);
jest.mock("./pages/PrizePage", () => () => "prize page");
jest.mock("./pages/PrizeTermsPage", () => () => "prize terms page");
jest.mock("./pages/ChangeName", () => () => null);
jest.mock("./pages/ChangeDiscipline", () => () => null);
jest.mock("./pages/ForgotPasswordPage", () => () => null);
jest.mock("./pages/ResetPasswordPage", () => () => null);
jest.mock("./pages/SmsLoginPage", () => () => null);
jest.mock("./pages/CompetitionPage", () => () => null);
jest.mock("./pages/AdminRegistrationsPage", () => () => null);
jest.mock("./pages/AboutPage", () => () => null);

const open = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );

test("the front page is the home page", () => {
  open("/");
  expect(screen.getByText("home page")).toBeInTheDocument();
});

test("the prize rules are public", () => {
  const { container } = open("/prize-terms");
  expect(container.textContent).toBe("prize terms page");
});

test("the prize wheel needs a signed-in customer", () => {
  const { container } = open("/prize");
  expect(container.textContent).toBe("signed-in only: prize page");
});

test("an unknown address goes to the home page", () => {
  open("/no-such-page");
  expect(screen.getByText("home page")).toBeInTheDocument();
});
