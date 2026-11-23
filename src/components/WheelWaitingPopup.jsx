// src/components/WheelWaitingPopup.jsx
//
// "The wheel is waiting": a short announcement when a signed-in customer opens
// the site and has a spin available (an order not yet spun, or an unused spin
// credit), with a "spin now" button and a way to close it.
//
// It must not be annoying, so the rules (src/lib/wheelWaiting.js, tested) are
// strict: once per visit, a dismissal is remembered and it returns only when a
// NEW spin appears, never on the wheel page, the admin pages, login / sign-up,
// the register flow, or over the win popup. It is mounted inside
// MaintenanceGate, so the maintenance screen never shows it either.
//
// The read is ONE cheap read per session (src/lib/wheelSources.js keeps it in
// memory); route changes only re-look at that cache. The server still decides
// what can really be spun.

import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/AuthContext";
import { PRIZE_WHEEL } from "../config/features";
import { wheelOpen } from "../config/prizes";
import { availableSpins, loadWheelSources, spinLink } from "../lib/wheelSources";
import {
  isExcludedPath, readSeen, readShownThisVisit, shouldShow, writeSeen, writeShownThisVisit,
} from "../lib/wheelWaiting";
import { useModalFocus } from "../lib/useModalFocus";
import { useWinOpen } from "../lib/winOpen";
import "../pages/prize.css";

export default function WheelWaitingPopup() {
  const { t } = useTranslation();
  const auth = useAuth();
  const user = auth?.user || null;
  const { pathname } = useLocation();
  const winOpen = useWinOpen();
  const [avail, setAvail] = useState(null);   // availableSpins(...) | null
  const [open, setOpen] = useState(false);

  // One cached read after sign-in; looked at again on a route change (a spin
  // made on /prize resets the cache, so the next look is fresh).
  useEffect(() => {
    if (!PRIZE_WHEEL || !user?.uid || !wheelOpen()) { setAvail(null); return undefined; }
    let on = true;
    loadWheelSources(user.uid).then((src) => on && setAvail(availableSpins(src)));
    return () => { on = false; };
  }, [user?.uid, pathname]);

  // Decide, once, whether to open it.
  useEffect(() => {
    if (open || !avail) return;
    const yes = shouldShow({
      pathname,
      signedIn: !!user,
      wheelOpen: wheelOpen(),
      total: avail.total,
      fingerprint: avail.fingerprint,
      seen: readSeen(),
      shownThisVisit: readShownThisVisit(),
      winOpen,
    });
    if (yes) {
      writeShownThisVisit();
      setOpen(true);
    }
  }, [avail, pathname, user, winOpen, open]);

  const visible = open && !!avail && !winOpen && !isExcludedPath(pathname) && !!user;

  const dismiss = () => {
    if (avail) writeSeen(avail.fingerprint); // remembered: comes back only for a NEW spin
    setOpen(false);
  };

  if (!visible) return null;
  return <Dialog avail={avail} onClose={dismiss} t={t} />;
}

function Dialog({ avail, onClose, t }) {
  const cardRef = useRef(null);
  useModalFocus(cardRef, onClose, ".wwp-go");
  return (
    <div className="prize-scope">
      <div className="prize-modal wwp" onClick={onClose}>
        <div
          ref={cardRef}
          className="prize-modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wwp-title"
          aria-describedby="wwp-body"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="prize-eyebrow">{t("prize.eyebrow")}</p>
          <h2 id="wwp-title" className="prize-won">{t("prize.waiting.title")}</h2>
          <p id="wwp-body" className="prize-fine wwp-body">
            {avail.total > 1 ? t("prize.waiting.bodyMany", { count: avail.total }) : t("prize.waiting.bodyOne")}
          </p>
          <Link className="prize-btn prize-btn-solid wwp-go" to={spinLink(avail)} onClick={onClose}>
            {t("prize.waiting.go")}
          </Link>
          <button type="button" className="prize-btn wwp-later" onClick={onClose}>
            {t("prize.waiting.later")}
          </button>
        </div>
      </div>
    </div>
  );
}
