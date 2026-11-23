// src/components/ReferralShare.jsx
//
// "Bring a friend": the customer's own referral code and link, with a copy
// button and a WhatsApp share. Shown on /prize and under "My gifts" on /me.
//
// The code is created by the `getReferralCode` Cloud Function on first ask and
// is the same every time. It needs an order: before the first one there is
// nothing to share yet, and the block says so instead of vanishing.
//
// What the code EARNS is decided by the server, not here: one spin per new
// friend whose deposit is paid, up to REFERRAL_CREDIT_CAP.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getReferralCode } from "../lib/rewards";
import { REFERRAL_CREDIT_CAP } from "../config/prizes";
import "./ReferralShare.css";

/** The sign-up link a friend opens: /register?ref=FR-XXXXXX on this site. */
export const referralLink = (code) =>
  `${typeof window !== "undefined" ? window.location.origin : ""}/register?ref=${encodeURIComponent(code)}`;

export default function ReferralShare({ uid }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ phase: "loading", code: "" }); // loading | ready | none | error
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let on = true;
    getReferralCode()
      .then((code) => on && setState({ phase: "ready", code }))
      .catch((e) => on && setState({ phase: e?.code === "no-orders" ? "none" : "error", code: "" }));
    return () => { on = false; };
  }, [uid]);

  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(id);
  }, [copied]);

  if (state.phase === "loading" || state.phase === "error") return null; // a failed read costs a block, never the page

  const link = state.code ? referralLink(state.code) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard (an old browser, or no permission): select the text so a long press can copy it.
      const el = document.getElementById("ref-link");
      if (el && window.getSelection) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
  };
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(t("prize.referral.shareMessage", { link }))}`;

  return (
    <section className="prize-scope ref-share" aria-labelledby="ref-title">
      <h2 id="ref-title" className="ref-title">{t("prize.referral.title")}</h2>
      {state.phase === "none" ? (
        <p className="ref-body">{t("prize.referral.none")}</p>
      ) : (
        <>
          <p className="ref-body">{t("prize.referral.body", { max: REFERRAL_CREDIT_CAP })}</p>
          <p className="ref-label">{t("prize.referral.codeLabel")}</p>
          <div className="ref-code" dir="ltr" translate="no">{state.code}</div>
          <p id="ref-link" className="ref-link" dir="ltr" translate="no">{link}</p>
          <div className="ref-actions">
            <button type="button" className="ref-btn" onClick={copy}>
              {copied ? t("prize.referral.copied") : t("prize.referral.copy")}
            </button>
            <a className="ref-btn ref-btn-solid" href={whatsapp} target="_blank" rel="noopener noreferrer">
              {t("prize.referral.share")}
            </a>
          </div>
          <p className="ref-note" role="status" aria-live="polite">{copied ? t("prize.referral.copiedNote") : ""}</p>
          <p className="ref-fine">{t("prize.referral.fine")}</p>
        </>
      )}
    </section>
  );
}
