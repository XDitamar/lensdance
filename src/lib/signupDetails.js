// src/lib/signupDetails.js
//
// Reads a stored competition sign-up for the screens that show it
// (/admin/registrations and /my-competitions). Every field the Grand Prix and
// second-photographer options added is optional, so a record from before them
// reads as it always did. Nothing is recalculated: the total and deposit are the
// ones the rider was shown.

import { GRAND_PRIX_CLASSES } from "../config/grandPrix";

const list = (v) => (Array.isArray(v) ? v : []);
const amount = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const classOf = (v) => (GRAND_PRIX_CLASSES.includes(v) ? v : null);

/**
 * @returns {{
 *   perDay: boolean, packages: string[],
 *   days: { day: string, packageId: string|null, label: string, secondShooter: boolean }[],
 *   grandPrix: { day: string|null, classId: string, secondRound: boolean }[],
 *   secondShooter: boolean, total: number|null, deposit: number|null, currency: string,
 * }}
 */
export function signupDetails(reg) {
  const r = reg || {};
  const stored = list(r.dayPackages).filter((d) => d && d.day);
  const perDay = stored.length > 0;
  const secondShooter = !!r.secondShooter;
  /* With the box ticked once for the whole sign-up no day says anything; when it
     was chosen per day, the days that have it say so. */
  const flagged = stored.some((d) => d.secondShooter === true);

  const days = stored.map((d) => ({
    day: d.day,
    packageId: d.packageId || null,
    label: d.package || "",
    secondShooter: secondShooter && (!flagged || d.secondShooter === true),
  }));

  const grandPrix = (perDay ? stored : [r])
    .filter((d) => classOf(d.grandPrixClass))
    .map((d) => ({
      day: perDay ? d.day : null,
      classId: d.grandPrixClass,
      secondRound: d.secondRound === true,
    }));

  return {
    perDay,
    packages: list(r.packages),
    days,
    grandPrix,
    secondShooter,
    total: amount(r.totalAmount),
    deposit: amount(r.depositAmount),
    currency: r.currency || r.secondShooter?.currency || "ILS",
  };
}

/**
 * The package tags of a sign-up.
 * @param details       from signupDetails()
 * @param t             translation function
 * @param regularLabel  id -> the regular price list's label
 * @param perDay        list a several-day sign-up day by day (the admin list does);
 *                      one with a second photographer is always listed that way,
 *                      because the ids alone cannot say which price list they are on
 */
export function packageTags(details, t, regularLabel, { perDay }) {
  const priority = details.packages.filter((id) => id === "priority").map(regularLabel);
  if (details.perDay && (perDay || details.secondShooter)) {
    return [...details.days.map((d) => `${d.day} · ${d.label}`), ...priority];
  }
  return details.packages.map((id) => (details.secondShooter && id !== "priority"
    ? t(`competition.secondShooter.names.${id}`)
    : regularLabel(id)));
}
