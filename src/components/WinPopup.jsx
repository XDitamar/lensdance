// src/components/WinPopup.jsx
//
// "You won": the popup that opens the moment the wheel stops, on /prize and on
// the home page. It is the ONLY place the prize is announced; nothing stays
// listed under the wheel. The prize is also saved for the customer under
// "My gifts" on /me (name, code and the date it is valid until), which is what
// the line at the bottom points to.
//
// Accessible: role=dialog, focus moves to the close button, Escape and a tap on
// the backdrop close it, and focus returns to where it was.

import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { dmy } from "../config/prizes";
import { useModalFocus } from "../lib/useModalFocus";
import { setWinOpen } from "../lib/winOpen";
import "../pages/prize.css";

export default function WinPopup({ won, onClose }) {
  const { t } = useTranslation();
  const cardRef = useRef(null);
  useModalFocus(cardRef, onClose, ".prize-modal-close");

  // Tells the "the wheel is waiting" popup to keep away while this one is open.
  useEffect(() => {
    setWinOpen(true);
    return () => setWinOpen(false);
  }, []);

  if (!won) return null;
  const name = t(`prize.items.${won.prize.id}.explain`, { defaultValue: "" })
    || t(`prize.items.${won.prize.id}.label`, { defaultValue: won.prize.label || "" });

  return (
    <div className="prize-scope">
      <div className="prize-modal prize-modal-top" onClick={onClose}>
        <div
          ref={cardRef}
          className={`prize-modal-card tier-${won.prize.tier || "common"}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="prize-win-title"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="prize-eyebrow">{t("prize.won")}</p>
          <h2 id="prize-win-title" className="prize-won">{name}</h2>
          <div className="prize-code" dir="ltr">{won.code}</div>
          {won.validUntil && (
            <p className="prize-fine">{t("prize.validUntil", { date: dmy(won.validUntil) })}</p>
          )}
          {won.test ? (
            <p className="prize-fine">{t("prize.test.note")}</p>
          ) : (
            <>
              <p className="prize-fine">{t("prize.codeNote")}</p>
              <p className="prize-fine">
                {t("prize.savedInMe")}{" "}
                <Link className="prize-link" to="/me#gifts" onClick={onClose}>{t("prize.savedInMeLink")}</Link>
              </p>
            </>
          )}
          <button type="button" className="prize-btn prize-btn-solid prize-modal-close" onClick={onClose}>
            {t("prize.closeWin")}
          </button>
        </div>
      </div>
    </div>
  );
}
