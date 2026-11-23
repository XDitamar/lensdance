// src/components/ReferralApply.jsx
//
// "I came through a friend": the other end of the referral link, on the sign-up
// form. The code arrives from the link (?ref=, remembered by src/lib/referral.js)
// or is typed here, in the same style and phone-first rules as PrizeCodeApply
// (it borrows its classes: 44px targets, a 16px field, Enter does not submit the
// whole form).
//
// It checks only that the code LOOKS right. Whether it is a real code, whose it
// is and whether it earns anything is decided by the server later, when the
// admin marks the deposit paid; the form just carries it as `referredBy`.

import React, { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { normaliseReferral, readRef } from "../lib/referral";
import "./PrizeCodeApply.css";

/** @param {{ onChange: (code: string | null) => void }} props */
export default function ReferralApply({ onChange }) {
  const { t } = useTranslation();
  const [applied, setApplied] = useState(null); // "FR-XXXXXX" | null
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  // A code that came with the link is attached at once; the customer can remove it.
  useEffect(() => {
    const fromLink = readRef();
    if (fromLink) setApplied(fromLink);
  }, []);

  useEffect(() => { onChange(applied); }, [applied, onChange]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const apply = () => {
    const code = normaliseReferral(value);
    if (!code) { setError(t("competition.referral.invalid")); return; }
    setError("");
    setApplied(code);
    setOpen(false);
  };

  if (applied) {
    return (
      <div className="pca">
        <div className="pca-box pca-applied">
          <p className="pca-line">
            <Trans
              i18nKey="competition.referral.applied"
              values={{ code: applied }}
              components={{ c: <bdi translate="no" className="pca-code" /> }}
            />
          </p>
          <p className="pca-line pca-note">{t("competition.referral.appliedNote")}</p>
          <button type="button" className="pca-btn pca-btn-quiet" onClick={() => { setApplied(null); setValue(""); }}>
            {t("competition.referral.remove")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pca">
      <button
        type="button"
        className="pca-toggle"
        aria-expanded={open}
        aria-controls="ref-panel"
        onClick={() => setOpen((o) => !o)}
      >
        {t("competition.referral.toggle")}
      </button>

      {open && (
        <div className="pca-box" id="ref-panel">
          <div className="pca-row">
            <input
              ref={inputRef}
              className="pca-input"
              type="text"
              dir="ltr"
              enterKeyHint="done"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={24}
              value={value}
              placeholder={t("competition.referral.placeholder")}
              aria-label={t("competition.referral.label")}
              onChange={(e) => { setValue(e.target.value); setError(""); }}
              // Enter applies the code. It must NOT submit the whole registration.
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }}
            />
            <button type="button" className="pca-btn" onClick={apply}>{t("competition.referral.apply")}</button>
          </div>
          <p className={`pca-msg${error ? " pca-msg-error" : ""}`} role="status" aria-live="polite">{error}</p>
        </div>
      )}
    </div>
  );
}
