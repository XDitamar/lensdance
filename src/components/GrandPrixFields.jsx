// src/components/GrandPrixFields.jsx
//
// "Grand Prix" in the class area of the sign-up form, shown only for a
// competition that has it switched on: for each chosen day, a tick, the four
// classes and the second-round add-on. The free-text class box above stays as it
// is (the roster reads the entry number out of it).
//
// It holds no state and works out no money: the page owns the choices, and the
// price shown is the one src/lib/signupOrder.js charges.

import React from "react";
import { useTranslation } from "react-i18next";
import { GRAND_PRIX_CLASSES } from "../config/grandPrix";
import { formatMoney } from "../config/pricing";
import { secondRoundPrice } from "../lib/signupOrder";
import "./SignupExtras.css";

/**
 * props
 *   items    the order's items, one per chosen day (see buildOrder)
 *   choices  by day: { grandPrix, grandPrixClass, secondRound }
 *   offered  { secondRound } from featuresFor()
 *   order    the order, for its price set, currency and mode
 *   onChange(day, patch)
 */
export default function GrandPrixFields({ items, choices, offered, order, onChange }) {
  const { t } = useTranslation();

  if (items.length === 0) return <p className="sx-hint">{t("competition.grandPrix.pickDay")}</p>;

  return (
    <div className="sx-gp">
      {items.map(({ day, packageId, secondShooter }, i) => {
        const choice = choices[day] || {};
        const price = secondRoundPrice(order.priceSet, packageId, secondShooter, order.mode);
        // A day's text has spaces, which an id reference cannot: number them.
        const priceId = `gp-price-${i}`;
        return (
          <div key={day} className="sx-block">
            <label className="sx-row">
              <input
                type="checkbox"
                checked={!!choice.grandPrix}
                /* Unticking forgets the class and the second round, so ticking
                   it again starts clean. */
                onChange={(e) => onChange(day, e.target.checked
                  ? { grandPrix: true }
                  : { grandPrix: false, grandPrixClass: null, secondRound: false })}
              />
              <span>
                {items.length > 1
                  ? t("competition.grandPrix.toggleDay", { day: day.split(" · ")[0] })
                  : t("competition.grandPrix.toggle")}
              </span>
            </label>

            {choice.grandPrix && (
              <div className="sx-inner">
                <fieldset className="sx-set">
                  <legend>{t("competition.grandPrix.classLabel")}</legend>
                  {GRAND_PRIX_CLASSES.map((id) => (
                    <label key={id} className="sx-row">
                      <input
                        type="radio"
                        name={`gp-class-${day}`}
                        checked={choice.grandPrixClass === id}
                        onChange={() => onChange(day, { grandPrixClass: id })}
                      />
                      <span>{t(`competition.grandPrix.classes.${id}`)}</span>
                    </label>
                  ))}
                </fieldset>

                {/* A chosen package that takes no second round is not offered one. */}
                {offered.secondRound && !(packageId && price == null) && (
                  <>
                    <label className="sx-row">
                      <input
                        type="checkbox"
                        checked={!!choice.secondRound}
                        aria-describedby={priceId}
                        onChange={(e) => onChange(day, { secondRound: e.target.checked })}
                      />
                      <span>{t("competition.grandPrix.secondRound")}</span>
                    </label>
                    {/* One line, always there, so choosing a package moves nothing. */}
                    <p className="sx-price" id={priceId}>
                      {price == null
                        ? t("competition.grandPrix.secondRoundNoPackage")
                        : t("competition.grandPrix.secondRoundPrice", { price: formatMoney(price, order.currency) })}
                    </p>
                  </>
                )}
                <p className="sx-hint">{t("competition.grandPrix.entryHint")}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
