// src/lib/signupOrder.js
//
// What a competition sign-up orders and what it costs. Pure, and the ONE place
// the money is worked out: the total the form shows, the deposit, the priority
// add-on and what is stored on the registration all come from here.
//
// The form's state may hold choices that no longer apply (a day unticked, Grand
// Prix switched off, a package that is not on the list any more). buildOrder
// reads only what is valid right now, so none of that is priced or stored.
//
// Numbers live in src/config/pricing.js.

import {
  DEPOSIT_RATE,
  PRICE_SETS,
  PRIORITY_RATE,
  SECOND_ROUND_KIND,
  SECOND_ROUND_PRICES,
  SECOND_SHOOTER_MODE,
  SECOND_SHOOTER_PACKAGE_IDS,
  SECOND_SHOOTER_PRICES,
  SECOND_SHOOTER_PRIORITY,
  SECOND_SHOOTER_SCOPE,
} from "../config/pricing";
import { GRAND_PRIX_CLASSES } from "../config/grandPrix";

/** Which amounts of the regular price set make up each package. */
const REGULAR_KEYS = {
  photos: ["entryPerson"],
  video: ["videoPackage"],
  extended: ["extendedEntry"],
  short: ["shortVideo"],
  obstacle: ["obstacleVideo"],
  short_extended: ["shortVideo", "extendedEntry"],
};

/** The packages on the regular list (the combined one exists only with a second photographer). */
export const REGULAR_PACKAGE_IDS = ["photos", "video", "extended", "short", "obstacle"];

const CONFIGURED = { mode: SECOND_SHOOTER_MODE, scope: SECOND_SHOOTER_SCOPE, priority: SECOND_SHOOTER_PRIORITY };

const regularAmount = (setName, packageId) =>
  REGULAR_KEYS[packageId].reduce((sum, key) => sum + PRICE_SETS[setName].amounts[key], 0);

/**
 * The add-ons a competition offers to a visitor on this price set. A paid add-on
 * with no price in the set is not offered, so nothing can be sold for 0.
 */
export function featuresFor(competition, setName) {
  const grandPrix = competition?.grandPrix === true;
  return {
    grandPrix,
    secondRound: grandPrix && !!SECOND_ROUND_PRICES[setName],
    secondShooter: competition?.secondShooter === true && !!SECOND_SHOOTER_PRICES[setName],
  };
}

/** The priority add-on's price. */
export function priorityAmount(setName, withSecondShooter, rule = SECOND_SHOOTER_PRIORITY) {
  const scaled = withSecondShooter && rule === "secondShooter" && SECOND_SHOOTER_PRICES[setName];
  const base = scaled ? SECOND_SHOOTER_PRICES[setName].photos : PRICE_SETS[setName].amounts.entryPerson;
  return Math.round(base * PRIORITY_RATE);
}

/** One day's package price, without the second round. Also what the list prints. */
export function packagePrice(setName, packageId, secondShooter, mode = SECOND_SHOOTER_MODE) {
  if (!secondShooter) return regularAmount(setName, packageId);
  const own = SECOND_SHOOTER_PRICES[setName][packageId];
  return mode === "add" ? own + regularAmount(setName, packageId) : own;
}

/** The second round's surcharge for one package, or null when there is none to offer. */
export function secondRoundPrice(setName, packageId, secondShooter, mode = SECOND_SHOOTER_MODE) {
  const kind = SECOND_ROUND_KIND[packageId];
  const prices = SECOND_ROUND_PRICES[setName];
  if (!kind || !prices) return null;
  if (!secondShooter) return prices.solo[kind];
  return mode === "add" ? prices.secondShooter[kind] + prices.solo[kind] : prices.secondShooter[kind];
}

/**
 * @param {string[]} days          the days ticked on the form
 * @param {object}   choices       by day: { packageId, grandPrix, grandPrixClass, secondRound, secondShooter }
 * @param {boolean}  secondShooter the once-per-sign-up box (scope "order")
 * @param {boolean}  priority      the priority add-on
 * @param {object}   features      from featuresFor()
 * @param {string}   setName       the visitor's price set
 * @param {object}   rules         { mode, scope, priority }, the configured switches unless a test says otherwise
 */
export function buildOrder({
  days, choices = {}, secondShooter = false, priority = false, features, setName, rules = CONFIGURED,
}) {
  const missingClass = [];

  const items = (days || []).map((day) => {
    const choice = choices[day] || {};
    const second = features.secondShooter
      && (rules.scope === "day" ? choice.secondShooter === true : secondShooter === true);
    const list = second ? SECOND_SHOOTER_PACKAGE_IDS : REGULAR_PACKAGE_IDS;
    const packageId = list.includes(choice.packageId) ? choice.packageId : null;

    const wantsGrandPrix = features.grandPrix && choice.grandPrix === true;
    const grandPrixClass = wantsGrandPrix && GRAND_PRIX_CLASSES.includes(choice.grandPrixClass)
      ? choice.grandPrixClass : null;
    if (wantsGrandPrix && !grandPrixClass) missingClass.push(day);

    const secondRound = !!(features.secondRound && grandPrixClass && choice.secondRound === true
      && packageId && SECOND_ROUND_KIND[packageId]);

    const amount = packageId
      ? packagePrice(setName, packageId, second, rules.mode)
        + (secondRound ? secondRoundPrice(setName, packageId, second, rules.mode) : 0)
      : 0;

    return { day, packageId, grandPrixClass, secondRound, secondShooter: second, amount };
  });

  const extra = priority ? priorityAmount(setName, items.some((i) => i.secondShooter), rules.priority) : 0;
  const total = items.reduce((sum, i) => sum + i.amount, 0) + extra;
  const deposit = Math.round(total * DEPOSIT_RATE);

  return {
    items,
    priority: !!priority,
    priorityAmount: extra,
    /* Only a competition with a switch on shows a total and stores anything new. */
    featured: features.grandPrix || features.secondShooter,
    priceSet: setName,
    currency: PRICE_SETS[setName].currency,
    mode: rules.mode,
    scope: rules.scope,
    total,
    deposit,
    balance: total - deposit,
    missingClass,
  };
}

/** Only what was chosen: a registration never carries `false` or `null` for these. */
const chosen = (item) => ({
  ...(item.grandPrixClass ? { grandPrixClass: item.grandPrixClass } : {}),
  ...(item.secondRound ? { secondRound: true } : {}),
});

/**
 * The new, optional registration fields.
 *   fields     go on the registration itself
 *   dayExtras  one per day of a several-day sign-up, to merge into dayPackages[i]
 * Both are empty for a competition with no switch on, so its record is unchanged.
 */
export function registrationFields(order) {
  if (!order.featured) return { fields: {}, dayExtras: [] };
  const several = order.items.length > 1;
  const withSecond = order.items.filter((i) => i.secondShooter);

  return {
    fields: {
      ...(several || !order.items[0] ? {} : chosen(order.items[0])),
      ...(withSecond.length
        ? {
          secondShooter: {
            priceList: order.priceSet,
            currency: order.currency,
            mode: order.mode,
            packageIds: withSecond.map((i) => i.packageId),
          },
        }
        : {}),
      totalAmount: order.total,
      depositAmount: order.deposit,
      currency: order.currency,
    },
    dayExtras: several
      ? order.items.map((i) => ({
        packageId: i.packageId,
        ...chosen(i),
        ...(order.scope === "day" && i.secondShooter ? { secondShooter: true } : {}),
      }))
      : [],
  };
}
