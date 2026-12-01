// src/components/SignupSummary.jsx
//
// What the sign-up comes to: each day's package, the add-ons, the total, the
// deposit and the balance. Shown only for a competition with a Grand Prix or
// second-photographer switch on; the numbers are exactly the ones stored.

import React from "react";
import { useTranslation } from "react-i18next";
import { DEPOSIT_RATE, formatMoney } from "../config/pricing";
import "./SignupExtras.css";

/**
 * props
 *   order       from buildOrder()
 *   nameOf(item) the package's name as the list shows it
 *   giftAttached true when a wheel gift code is on the order (the total is before it)
 */
export default function SignupSummary({ order, nameOf, giftAttached }) {
  const { t } = useTranslation();
  /* <bdi> keeps "60 ₪" in its own direction inside either kind of line. */
  const money = (n) => <bdi>{formatMoney(n, order.currency)}</bdi>;
  const several = order.items.length > 1;

  return (
    <div className="sx-summary" role="group" aria-labelledby="sx-summary-title">
      <h2 id="sx-summary-title" className="sx-title">{t("competition.summary.title")}</h2>
      <dl>
        {order.items.map((item) => (
          <div key={item.day} className="sx-line">
            <dt>
              {several && <span className="sx-day">{item.day.split(" · ")[0]}</span>}
              <span>{item.packageId ? nameOf(item) : t("competition.summary.pending")}</span>
              {item.grandPrixClass && <small>{t(`competition.grandPrix.classes.${item.grandPrixClass}`)}</small>}
              {item.secondRound && <small>{t("competition.summary.secondRound")}</small>}
              {item.secondShooter && <small>{t("competition.summary.secondShooter")}</small>}
            </dt>
            <dd>{item.packageId ? money(item.amount) : "—"}</dd>
          </div>
        ))}
        {order.priority && (
          <div className="sx-line">
            <dt>{t("pricing.priority.title")}</dt>
            <dd>{money(order.priorityAmount)}</dd>
          </div>
        )}
        <div className="sx-line sx-total">
          <dt>{t("competition.summary.total")}</dt>
          <dd data-testid="summary-total">{money(order.total)}</dd>
        </div>
        <div className="sx-line sx-deposit">
          <dt>{t("competition.summary.deposit", { percent: Math.round(DEPOSIT_RATE * 100) })}</dt>
          <dd data-testid="summary-deposit">{money(order.deposit)}</dd>
        </div>
        <div className="sx-line">
          <dt>{t("competition.summary.balance")}</dt>
          <dd data-testid="summary-balance">{money(order.balance)}</dd>
        </div>
      </dl>
      {giftAttached && <p className="sx-hint">{t("competition.summary.beforeGift")}</p>}
    </div>
  );
}
