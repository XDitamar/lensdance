// src/components/HomeWheelBand.jsx
//
// "Spin and win a gift", on the home page. The wheel itself is the same
// PrizeWheel component as /prize (extracted, not copied), opened in a popup.
//
// WHO CAN SPIN is exactly who can on /prize, and the server decides: only a
// signed-in customer with an order that has not been spun, or an unused spin
// credit. Everyone else sees a plain call to action (log in, or register)
// instead of a spin button. There are no anonymous prizes: a free prize with no
// purchase behind it has a cost and a legal side nobody has signed off.
//
// The band only exists while the wheel is open (until 31.12.2026).

import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/AuthContext";
import { PRIZE_WHEEL } from "../config/features";
import { PRIZE_WHEEL_UNTIL, dmy, wheelOpen } from "../config/prizes";
import { availableSpins, loadWheelSources, resetWheelSources } from "../lib/wheelSources";
import { useSpinFlow } from "../lib/useSpinFlow";
import { useModalFocus } from "../lib/useModalFocus";
import WinPopup from "./WinPopup";
import "./HomeWheelBand.css";

// The wheel and its animation are only fetched when someone opens it.
const PrizeWheel = lazy(() => import("./PrizeWheel"));

export default function HomeWheelBand() {
  const { t } = useTranslation();
  const auth = useAuth();
  const user = auth?.user || null;
  const authLoading = auth?.loading;
  const [avail, setAvail] = useState(null); // availableSpins(...) | null while unknown
  const [open, setOpen] = useState(false);

  const refresh = useCallback(() => {
    if (!user?.uid) return Promise.resolve();
    return loadWheelSources(user.uid).then((src) => setAvail(availableSpins(src)));
  }, [user?.uid]);

  useEffect(() => {
    if (!PRIZE_WHEEL || !user?.uid) { setAvail(null); return; }
    refresh();
  }, [user?.uid, refresh]);

  if (!PRIZE_WHEEL || !wheelOpen() || authLoading) return null;

  const canSpin = !!avail && avail.total > 0;

  return (
    <section className="prize-scope hwb" aria-labelledby="hwb-title">
      <div className="hwb-inner">
        <svg className="hwb-mark" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false">
          <circle cx="32" cy="32" r="29" fill="var(--pz-rim)" stroke="var(--pz-camel)" strokeWidth="1.5" />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4;
            const b = ((i + 1) * Math.PI) / 4;
            const pt = (ang) => `${(32 + 24 * Math.sin(ang)).toFixed(2)} ${(32 - 24 * Math.cos(ang)).toFixed(2)}`;
            return <path key={i} d={`M32 32 L${pt(a)} A24 24 0 0 1 ${pt(b)} Z`} fill={i % 2 ? "var(--pz-slice-b)" : "var(--pz-slice-a)"} stroke="var(--pz-camel)" strokeWidth=".6" />;
          })}
          <circle cx="32" cy="32" r="7" fill="var(--pz-surface)" stroke="var(--pz-camel)" strokeWidth="1" />
        </svg>
        <div className="hwb-text">
          <h2 id="hwb-title" className="hwb-title">{t("prize.home.title")}</h2>
          <p className="hwb-sub">
            {!user ? t("prize.home.signedOut") : canSpin ? t("prize.home.ready") : t("prize.home.noSpin")}
          </p>
        </div>
        <div className="hwb-actions">
          {canSpin ? (
            <button type="button" className="prize-btn prize-btn-solid hwb-btn" onClick={() => setOpen(true)}>
              {t("prize.home.spin")}
            </button>
          ) : !user ? (
            <>
              <Link className="prize-btn prize-btn-solid hwb-btn" to="/login">{t("prize.home.login")}</Link>
              <Link className="prize-btn hwb-btn" to="/register">{t("prize.home.register")}</Link>
            </>
          ) : (
            <Link className="prize-btn prize-btn-solid hwb-btn" to="/register">{t("prize.home.register")}</Link>
          )}
        </div>
        <p className="hwb-until">{t("prize.until", { date: dmy(PRIZE_WHEEL_UNTIL) })}</p>
      </div>

      {open && canSpin && (
        <WheelModal
          avail={avail}
          onClose={() => { setOpen(false); refresh(); }}
          onSpent={() => resetWheelSources()}
        />
      )}
    </section>
  );
}

/** The wheel in a popup. Spends a credit first, otherwise the oldest order waiting. */
function WheelModal({ avail, onClose, onSpent }) {
  const { t } = useTranslation();
  const cardRef = useRef(null);
  const wheelRef = useRef(null);
  const [wheelReady, setWheelReady] = useState(false);
  const { busy, won, showWin, setShowWin, error, ended, spin } = useSpinFlow(wheelRef, { onWon: onSpent });
  // The wheel is a lazy chunk: its ref arrives a moment after the popup opens.
  const setWheel = useCallback((r) => { wheelRef.current = r; setWheelReady(!!r); }, []);

  // While the win popup is open it owns Escape and focus; this one waits.
  useModalFocus(cardRef, onClose, ".hwb-spin");

  const source = avail.credits.length ? { creditId: avail.credits[0].id } : avail.orders[0]?.id;
  const label = avail.credits.length
    ? t("prize.home.usingCredit")
    : t("prize.orderReady", { order: avail.orders[0]?.label || "" });

  return (
    <>
    <div className="prize-modal hwb-modal" onClick={busy ? undefined : onClose}>
      <div
        ref={cardRef}
        className="prize-modal-card hwb-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hwb-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="hwb-modal-title" className="prize-won">{t("prize.home.title")}</h2>
        <Suspense fallback={<p className="prize-muted">{t("prize.loading")}</p>}>
          <div className="hwb-wheel">
            <PrizeWheel
              ref={setWheel}
              winnerId={won?.prize.id || null}
              tier={won?.prize.tier || null}
            />
          </div>
        </Suspense>
        {ended ? (
          <p className="prize-fine">{t("prize.errorEnded")}</p>
        ) : won ? null : (
          <>
            <button
              type="button"
              className="prize-btn prize-btn-solid hwb-spin"
              disabled={busy || !wheelReady}
              onClick={() => spin(source)}
            >
              {busy ? t("prize.spinning") : t("prize.spin")}
            </button>
            <p className="prize-count">{label}</p>
          </>
        )}
        {error && <p className="prize-error" role="alert">{`${t(`prize.${error.key}`)}${error.tail}`}</p>}
        <button type="button" className="prize-btn hwb-close" onClick={onClose} disabled={busy}>{t("prize.home.close")}</button>
      </div>
    </div>
    {/* Outside the backdrop above, so a tap on this popup never closes the wheel behind it. */}
    {showWin && won && <WinPopup won={won} onClose={() => setShowWin(false)} />}
    </>
  );
}
