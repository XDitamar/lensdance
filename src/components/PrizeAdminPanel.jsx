// src/components/PrizeAdminPanel.jsx
//
// A customer's prize-wheel gifts, for Alina, on the admin registrations page.
//
// The gifts come from users/{uid}/prizes, which only the Cloud Functions can
// write, so a document there IS genuine: there is nothing to "verify". For each
// prize this shows what it is, the order it was won on, when it expires, and
// whether it can be redeemed (and if not, why).
//
// Redeeming is done AGAINST A SPECIFIC LATER ORDER of the same customer: the
// choice only lists orders whose deposit is marked paid, that are not the order
// the prize was won on, and that were placed after it. The reasons shown here
// (src/lib/prizeRules.js) are a display copy; the `redeemPrize` function checks
// everything again on the server inside a transaction, including the rule that
// only a customer's earliest capped prize can ever be redeemed.

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchCredits, fetchRewards, grantSpins, redeemPrize, spendableCredits, undoRedeem } from "../lib/rewards";
import { checkPrize, checkTarget } from "../lib/prizeRules";
import { dmy, prizeById } from "../config/prizes";

const box = { marginTop: 10, borderTop: "1px solid #EDE8DF", paddingTop: 8, fontFamily: "Arial,sans-serif", fontSize: 12.5, color: "#4A3525" };
const muted = { color: "#6A5A50" };

/**
 * orders: this customer's orders, [{ id, label, depositPaid, submittedAt (ms), prizeCode }].
 * Kept in the parent's state, so marking a deposit paid updates the choices here.
 */
export default function PrizeAdminPanel({ uid, orders }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);       // { prizes, extras, redeemed }
  const [loadError, setLoadError] = useState("");
  const [choice, setChoice] = useState({});     // prize order id -> chosen order id
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState({});   // prize doc id -> message
  /* "Give spins": closed -> form -> one confirmation step -> done. */
  const [give, setGive] = useState({ open: false, count: 1, note: "", confirming: false, busy: false, message: "", error: "" });

  // Loaded on first open, not for every row of a long list.
  const load = async () => {
    if (data) return;
    try {
      const [rewards, credits] = await Promise.all([fetchRewards(uid, { strict: true }), fetchCredits(uid, { strict: true })]);
      setData({ ...rewards, credits });
      setLoadError("");
    } catch (e) {
      setLoadError(t("common.errorWithCode", { detail: e?.code || e?.message || "" }));
    }
  };

  const orderName = (id) => {
    const o = orders.find((x) => x.id === id);
    return o ? (o.label || id) : id;
  };

  const reasonText = (reason) =>
    ({
      "already-redeemed": t("admin.prizeAlreadyRedeemed"),
      expired: t("admin.prizeExpired"),
      "capped-limit": t("admin.prizeCappedLimit"),
      "same-order": t("admin.prizeWhySameOrder"),
      unpaid: t("admin.prizeWhyUnpaid"),
      "not-later": t("admin.prizeWhyNotLater"),
      "wrong-owner": t("admin.prizeWhyWrongOwner"),
    })[reason] || null;

  /** Later orders of this customer with the deposit paid, other than the winning one. */
  const eligibleOrders = (p) =>
    orders.filter(
      (o) =>
        checkTarget({
          uid,
          prize: p,
          target: { id: o.id, userId: uid, depositPaid: o.depositPaid, submittedAtMs: o.submittedAt },
        }) === null
    );

  /* The order, if any, on which the customer asked to use THIS prize (they wrote
     its code on the sign-up). Only a hint: it highlights the prize and
     pre-selects that order when it is one the prize can really be spent on. The
     button and redeemPrize still decide. */
  const requestedOrder = (p) => orders.find((o) => o.prizeCode && o.prizeCode === p.code) || null;
  const preselect = (p) => {
    const asked = requestedOrder(p);
    return asked && eligibleOrders(p).some((o) => o.id === asked.id) ? asked.id : "";
  };
  const chosen = (p) => choice[p.docId] ?? preselect(p);

  const fail = (p, e) =>
    setProblem((m) => ({
      ...m,
      [p.docId]: reasonText(e?.code) || t("common.errorWithCode", { detail: e?.code || e?.message || "" }),
    }));

  const redeem = async (p) => {
    const onOrderId = chosen(p);
    if (!onOrderId) return;
    setBusy(p.docId);
    setProblem((m) => ({ ...m, [p.docId]: "" }));
    try {
      await redeemPrize(uid, p.docId, onOrderId);
      setData((d) => ({
        ...d,
        prizes: d.prizes.map((x) => (x.docId === p.docId ? { ...x, redeemed: { at: Date.now(), orderId: onOrderId, by: "admin" } } : x)),
      }));
    } catch (e) {
      fail(p, e);
    } finally {
      setBusy(null);
    }
  };

  const undo = async (p) => {
    setBusy(p.docId);
    try {
      await undoRedeem(uid, p.docId);
      setData((d) => ({ ...d, prizes: d.prizes.map((x) => (x.docId === p.docId ? { ...x, redeemed: null } : x)) }));
    } catch (e) {
      fail(p, e);
    } finally {
      setBusy(null);
    }
  };

  const GIVE_ERRORS = {
    "bad-count": "admin.spins.errCount",
    "note-required": "admin.spins.errNote",
    "no-orders": "admin.spins.errNoOrders",
    "wheel-ended": "admin.spins.errEnded",
    "not-admin": "admin.spins.errAdmin",
  };
  const setG = (patch) => setGive((g) => ({ ...g, ...patch }));
  /* The form -> the confirmation. Nothing is sent until the confirmation. */
  const reviewGive = () => {
    if (!give.note.trim()) { setG({ error: t("admin.spins.errNote") }); return; }
    setG({ error: "", message: "", confirming: true });
  };
  const sendGive = async () => {
    setG({ busy: true, error: "" });
    try {
      await grantSpins(uid, give.count, give.note.trim());
      const credits = await fetchCredits(uid);
      setData((d) => ({ ...d, credits }));
      setGive({ open: false, count: 1, note: "", confirming: false, busy: false, message: t("admin.spins.done", { count: give.count }), error: "" });
    } catch (e) {
      const key = GIVE_ERRORS[e?.code];
      setG({ busy: false, confirming: false, error: key ? t(key) : t("common.errorWithCode", { detail: e?.code || e?.message || "" }) });
    }
  };
  const reasonLabel = (c) => (c.reason === "referral" ? t("admin.spins.reasonReferral") : t("admin.spins.reasonAdmin"));

  const rows = data ? [...data.prizes].sort((a, b) => (a.issuedAt || 0) - (b.issuedAt || 0)) : [];

  return (
    <details style={box} onToggle={(e) => { if (e.currentTarget.open) load(); }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>{t("admin.prizesTitle")}</summary>

      {loadError ? (
        <div style={{ color: "#8A2A1F", marginTop: 6 }}>{loadError}</div>
      ) : !data ? (
        <div style={{ ...muted, marginTop: 6 }}>{t("admin.prizeChecking")}</div>
      ) : rows.length === 0 ? (
        <div style={{ ...muted, marginTop: 6 }}>{t("admin.prizesNone")}</div>
      ) : (
        rows.map((p) => {
          const reason = checkPrize({ prize: p, allPrizes: rows });
          const extra = p.extra;
          const special = prizeById(p.prizeId)?.special;
          const options = reason ? [] : eligibleOrders(p);
          const asked = requestedOrder(p);

          return (
            <div key={p.docId} style={{ borderTop: "1px solid #F1ECE3", padding: "10px 0", ...(asked && !p.redeemed ? { background: "#FFF8EA" } : null) }}>
              <div>
                <strong>{prizeById(p.prizeId)?.label || p.prizeId}</strong>
                <span style={{ ...muted, marginInlineStart: 8, letterSpacing: ".08em" }}>{p.code}</span>
              </div>

              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 3 }}>
                <span style={muted}>{p.creditId ? t("admin.prizeWonByCredit") : t("admin.prizeWonOn", { order: orderName(p.orderId) })}</span>
                {p.validUntil && (
                  <span style={{ color: reason === "expired" ? "#8A2A1F" : "#6A5A50" }}>
                    {t("admin.prizeValidUntil", { date: dmy(p.validUntil) })}
                  </span>
                )}
                <span style={{ color: reason ? "#8A5A1F" : "#3F6B22", fontWeight: 600 }}>
                  {reason
                    ? `${t("admin.prizeRedeemableNo")}: ${reasonText(reason)}`
                    : t("admin.prizeRedeemableYes")}
                </span>
              </div>

              {asked && !p.redeemed && (
                <div style={{ color: "#7A4A1F", fontWeight: 600, marginTop: 3 }}>
                  {t("admin.prizeRequested", { order: orderName(asked.id) })}
                </div>
              )}

              {special && !extra && <div style={{ color: "#8A5A1F", marginTop: 3 }}>{t("admin.prizeAwaiting")}</div>}
              {extra?.type === "team" && (
                <div style={{ marginTop: 6 }}>
                  <div style={muted}>{t("admin.prizeTeamFriends")}</div>
                  <ol style={{ margin: "3px 0 0", paddingInlineStart: 20 }}>
                    {(extra.friends || []).map((f, i) => (
                      <li key={i}>{f.name} <span dir="ltr" style={muted}>{f.contact}</span></li>
                    ))}
                  </ol>
                  {extra.consent && <div style={{ color: "#3F6B22", marginTop: 3 }}>{t("admin.prizeConsentYes")}</div>}
                </div>
              )}
              {extra?.type === "jackpot" && (
                <div style={{ marginTop: 6 }}>
                  <div>{t("admin.prizeJackpotVideo")}: <strong>{extra.video?.label}</strong></div>
                  <div>{t("admin.prizeJackpotPack")}: <strong>{extra.pack?.label}</strong></div>
                </div>
              )}

              {p.redeemed ? (
                <div style={{ marginTop: 6, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ color: "#3F6B22" }}>
                    {t("admin.prizeRedeemedOnOrder", {
                      order: p.redeemed.orderId ? orderName(p.redeemed.orderId) : t("admin.prizeUnknownOrder"),
                      date: new Date(p.redeemed.at || Date.now()).toLocaleDateString("en-GB"),
                    })}
                  </span>
                  <button className="filter-button" disabled={busy === p.docId} onClick={() => undo(p)}>
                    {t("admin.prizeUndoRedeemed")}
                  </button>
                </div>
              ) : !reason ? (
                <div style={{ marginTop: 6, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {options.length === 0 ? (
                    <span style={{ color: "#8A5A1F" }}>{t("admin.prizeNoEligibleOrder")}</span>
                  ) : (
                    <>
                      <label style={muted}>
                        {t("admin.prizeRedeemOn")}{" "}
                        <select
                          value={chosen(p)}
                          onChange={(e) => setChoice((c) => ({ ...c, [p.docId]: e.target.value }))}
                          style={{ padding: "5px 6px", border: "1px solid #D7C9B8", fontSize: 12.5 }}
                        >
                          <option value="">{t("admin.prizeChooseOrder")}</option>
                          {options.map((o) => <option key={o.id} value={o.id}>{o.label || o.id}</option>)}
                        </select>
                      </label>
                      <button
                        className="filter-button"
                        disabled={!chosen(p) || busy === p.docId}
                        style={{ opacity: !chosen(p) ? 0.5 : 1 }}
                        onClick={() => redeem(p)}
                      >
                        {busy === p.docId ? t("admin.prizeChecking") : t("admin.prizeMarkRedeemed")}
                      </button>
                    </>
                  )}
                </div>
              ) : null}
              {problem[p.docId] && <div style={{ color: "#8A2A1F", marginTop: 4 }}>{problem[p.docId]}</div>}
            </div>
          );
        })
      )}

      {data && !loadError && (
        <div style={{ borderTop: "1px solid #EDE8DF", marginTop: 12, paddingTop: 10 }}>
          <strong>{t("admin.spins.title")}</strong>
          <div style={muted}>{t("admin.spins.unused", { count: spendableCredits(data.credits || []).length })}</div>

          {give.message && <div style={{ color: "#3F6B22", marginTop: 6 }}>{give.message}</div>}
          {give.error && <div style={{ color: "#8A2A1F", marginTop: 6 }}>{give.error}</div>}

          {!give.open ? (
            <button className="filter-button" style={{ marginTop: 8 }} onClick={() => setG({ open: true, message: "", error: "" })}>
              {t("admin.spins.give")}
            </button>
          ) : give.confirming ? (
            <div style={{ marginTop: 8, padding: 10, background: "#FFF8EA", border: "1px solid #EAD7BC" }}>
              <div style={{ fontWeight: 600 }}>{t("admin.spins.confirm", { count: give.count })}</div>
              <div style={{ ...muted, marginTop: 4 }}>{t("admin.spins.reason")}: {give.note.trim()}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button className="filter-button" disabled={give.busy} onClick={sendGive}>
                  {give.busy ? t("admin.prizeChecking") : t("admin.spins.confirmYes")}
                </button>
                <button className="filter-button" disabled={give.busy} onClick={() => setG({ confirming: false })}>
                  {t("admin.spins.back")}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 8, display: "grid", gap: 8, maxWidth: 360 }}>
              <label style={muted}>
                {t("admin.spins.howMany")}{" "}
                <select
                  value={give.count}
                  onChange={(e) => setG({ count: Number(e.target.value) })}
                  style={{ padding: "5px 6px", border: "1px solid #D7C9B8", fontSize: 12.5 }}
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label style={muted}>
                {t("admin.spins.reason")}
                <input
                  type="text"
                  value={give.note}
                  maxLength={200}
                  placeholder={t("admin.spins.reasonPlaceholder")}
                  onChange={(e) => setG({ note: e.target.value })}
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, padding: "6px 8px", border: "1px solid #D7C9B8", fontSize: 13 }}
                />
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="filter-button" onClick={reviewGive}>{t("admin.spins.continue")}</button>
                <button className="filter-button" onClick={() => setG({ open: false, error: "" })}>{t("common.cancel")}</button>
              </div>
            </div>
          )}

          {(data.credits || []).length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary style={{ cursor: "pointer", ...muted }}>{t("admin.spins.history")}</summary>
              <ul style={{ margin: "6px 0 0", paddingInlineStart: 18 }}>
                {[...data.credits].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((c) => (
                  <li key={c.id}>
                    {c.createdAt ? new Date(c.createdAt).toLocaleDateString("en-GB") : ""} · {reasonLabel(c)}
                    {c.note ? ` · ${c.note}` : ""} · {c.usedAt ? t("admin.spins.used") : t("admin.spins.waiting")}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </details>
  );
}
