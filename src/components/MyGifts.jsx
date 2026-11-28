// src/components/MyGifts.jsx
//
// "My gifts" on /me: what the customer has won (name, code, and the date it is
// valid until), the extra spins waiting for them, and their referral link.
//
// The prize wheel page no longer lists prizes under the wheel: the popup tells
// the customer when they win, and this is where the prize is kept for them.
// Read-only: the prizes are written only by the Cloud Functions, and Alina sees
// and redeems the same prizes from the admin registrations page.

import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PRIZE_WHEEL } from "../config/features";
import { dmy, isExpired, prizeById } from "../config/prizes";
import { fetchCredits, fetchRewards, spendableCredits } from "../lib/rewards";
import ReferralShare from "./ReferralShare";
import "./MyGifts.css";

export default function MyGifts({ uid }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [data, setData] = useState(null); // { prizes, extras, credits }

  useEffect(() => {
    if (!PRIZE_WHEEL || !uid) return undefined;
    let on = true;
    Promise.all([fetchRewards(uid), fetchCredits(uid)]).then(([r, c]) => on && setData({ prizes: r.prizes, extras: r.extras, credits: c }));
    return () => { on = false; };
  }, [uid]);

  // /me#gifts (the link in the win popup) lands on this block once it exists.
  useEffect(() => {
    if (data && location.hash === "#gifts") document.getElementById("gifts")?.scrollIntoView({ block: "start" });
  }, [data, location.hash]);

  if (!PRIZE_WHEEL || !uid || !data) return null;

  const open = spendableCredits(data.credits);
  const prizes = [...data.prizes].sort((a, b) => (b.createdAt || b.issuedAt || 0) - (a.createdAt || a.issuedAt || 0));
  const name = (p) => t(`prize.items.${p.prizeId}.label`, { defaultValue: p.label || "" });

  return (
    <section id="gifts" className="prize-scope mygifts" aria-labelledby="gifts-title">
      <h2 id="gifts-title" className="mygifts-title">{t("prize.gifts.title")}</h2>

      {prizes.length === 0 ? (
        <p className="mygifts-empty">{t("prize.gifts.empty")}</p>
      ) : (
        <ul className="mygifts-list">
          {prizes.map((p) => {
            const needsDetails = prizeById(p.prizeId)?.special && !data.extras?.[p.code];
            const state = p.redeemed ? t("prize.redeemed")
              : isExpired(p.validUntil) ? t("prize.expired")
              : needsDetails ? t("prize.pending")
              : p.validUntil ? t("prize.validUntil", { date: dmy(p.validUntil) }) : "";
            return (
              <li key={p.docId || p.code} className="mygifts-row">
                <span className="mygifts-main">
                  <span className="mygifts-name">{name(p)}</span>
                  <span className="mygifts-state">{state}</span>
                  {/* The details form lives on the wheel page. */}
                  {needsDetails && !p.redeemed && !isExpired(p.validUntil) && (
                    <span className="mygifts-todo"><Link className="prize-link" to="/prize">{t("prize.gifts.complete")}</Link></span>
                  )}
                </span>
                <span className="mygifts-code" dir="ltr" translate="no">{p.code}</span>
              </li>
            );
          })}
        </ul>
      )}

      {open.length > 0 && (
        <p className="mygifts-credits">
          {t("prize.creditsWaiting", { count: open.length })}
          <span className="prize-next"><Link className="prize-link" to="/prize">{t("prize.gifts.toWheel")}</Link></span>
        </p>
      )}

      <ReferralShare uid={uid} />
    </section>
  );
}
