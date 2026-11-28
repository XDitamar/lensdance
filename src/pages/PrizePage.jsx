// src/pages/PrizePage.jsx
//
// The client's prize wheel: /prize.
//
// The wheel itself (the picture, the animation, the slice buttons) is
// src/components/PrizeWheel.jsx, shared with the home page. This page decides
// what may be spun and what is shown around it.
//
// The wheel NEVER decides anything. It asks the `spin` Cloud Function, is told the answer,
// and rotates until it arrives there, so what the animation shows and what the
// client actually won cannot come apart.
//
// ODDS ARE NOT ON THIS PAGE, on purpose: no percentages and no "rare" or
// "common" wording anywhere here. They are published in the rules page
// (/prize-terms), generated from the same weights the server draws with, and
// this page links to it from the small print. Rarity (`tier`) only decides how
// much celebration the reveal gets.
//
// A SPIN COMES FROM AN ORDER OR FROM A CREDIT.
//   - /prize?order=<registrationId> is the wheel for that order: if the order has
//     no prize yet it can be spun (no deposit needed), otherwise the prize it
//     already won is shown, parked under the pointer. /prize with no order lists
//     the orders still waiting for a spin.
//   - A spin credit (earned by bringing a new friend, or given by the admin) is a
//     spin that belongs to no particular order; /prize offers it as "use a spin".
//
// The prize is not listed on this page after it is won: it is announced in a
// popup, and kept for the customer under "My gifts" on /me (and with Alina in
// the admin). It is stored once per order / credit by the `spin` Cloud Function,
// so there is nothing to reroll, and it can only be redeemed later, on another
// order whose deposit is paid (see src/lib/rewards.js and the admin page).
//
// The prize table is src/config/prizes.js (a generated copy of
// api/_prizes.js). All copy is in src/locales/*.json under `prize`.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase";
import {
  WHEEL,
  fetchCredits,
  fetchRewards,
  fetchWheelOrders,
  orderStates,
  saveExtra,
  spendableCredits,
  validateJackpot,
  validateTeam,
} from "../lib/rewards";
import { PRIZE_VALIDITY_DAYS, PRIZE_WHEEL_UNTIL, dmy, israelDay, prizeById } from "../config/prizes";
import { competitionLabel, fetchCompetitions, hasEnded } from "../lib/competitions";
import { useSpinFlow } from "../lib/useSpinFlow";
import { resetWheelSources } from "../lib/wheelSources";
import PrizeWheel from "../components/PrizeWheel";
import WinPopup from "../components/WinPopup";
import ReferralShare from "../components/ReferralShare";
import "./prize.css";

export default function PrizePage() {
  const { t } = useTranslation();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [params] = useSearchParams();
  const orderParam = params.get("order");
  /* /prize?test=1 shows a "test spin" button. It only reveals a button: the
     `spin` Cloud Function decides who may use it, so the parameter is no key. */
  const testMode = params.get("test") === "1";
  const [rewards, setRewards] = useState({ prizes: [], extras: {}, redeemed: {} });
  /* The customer's orders. null until read; [] when they have none (or the
     read failed, which is treated the same: nothing to spin for). */
  const [orders, setOrders] = useState(null);
  const [credits, setCredits] = useState([]);
  /* "What can I win": open on desktop, collapsed on a phone. */
  const [canOpen, setCanOpen] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(min-width: 1024px)").matches
  );
  const wheelRef = useRef(null);

  useEffect(() => onAuthStateChanged(auth, (u) => { setUser(u); if (!u) setLoading(false); }), []);

  useEffect(() => {
    if (!user?.uid) return undefined;
    let on = true;
    Promise.all([
      fetchRewards(user.uid),
      fetchWheelOrders(user.uid).catch((e) => { console.warn("Could not read orders:", e?.code || e); return []; }),
      fetchCredits(user.uid),
    ]).then(([r, o, c]) => { if (on) { setRewards(r); setOrders(o); setCredits(c); setLoading(false); } });
    return () => { on = false; };
  }, [user]);

  /* After a spin: add the prize to what this page knows, use up the credit, and
     make the "wheel is waiting" popup and the home page look again. */
  const onWon = useCallback((result) => {
    resetWheelSources();
    const docId = result.creditId || result.orderId;
    setRewards((r) => ({
      ...r,
      prizes: [
        ...r.prizes,
        {
          prizeId: result.prize.id,
          label: result.prize.label,
          tier: result.prize.tier,
          code: result.code,
          validUntil: result.validUntil,
          orderId: result.orderId,
          docId,
          creditId: result.creditId || null,
          redeemed: null,
          extra: null,
        },
      ],
    }));
    if (result.creditId) setCredits((list) => list.map((c) => (c.id === result.creditId ? { ...c, usedAt: Date.now() } : c)));
  }, []);

  const { busy, won, showWin, setShowWin, error, ended: endedState, spin } = useSpinFlow(wheelRef, { onWon });
  /* Past 31.12.2026 the wheel is closed to customers. In test mode it stays
     visible so it can still be checked (the server decides who may spin). */
  const ended = endedState && !testMode;

  const states = useMemo(() => orderStates(orders || [], rewards.prizes), [orders, rewards.prizes]);
  const selected = orderParam ? states.find((o) => o.id === orderParam) || null : null;
  const waiting = states.filter((o) => o.spinnable);
  const myCredits = useMemo(() => spendableCredits(credits), [credits]);
  const canSpin = !!selected?.spinnable;
  /* What lights up on the wheel: the prize just won, or, when an order that was
     already spun is opened, the prize it won earlier. */
  const shownPrize = won
    ? { id: won.prize.id, tier: won.prize.tier }
    : selected?.prize ? { id: selected.prize.prizeId, tier: selected.prize.tier } : null;
  /* Written like every other date around the wheel: 25.11.2026 in all languages. */
  const dateOf = (ms) => (ms ? dmy(israelDay(new Date(ms))) : "");

  /* An order that was spun before is parked on its prize, so the wheel and the
     page agree on a reload. */
  const parkedIndex = !won && selected?.prize ? WHEEL.findIndex((p) => p.id === selected.prize.prizeId) : -1;
  const prizeName = useCallback(
    (id, fallback) => t(`prize.items.${id}.label`, { defaultValue: fallback || "" }),
    [t]
  );
  const explain = useCallback((id) => t(`prize.items.${id}.explain`, { defaultValue: "" }), [t]);

  const spinOrder = () => { if (canSpin && !busy) spin(selected.id); };
  const spinCredit = () => { if (myCredits.length && !busy) spin({ creditId: myCredits[0].id }); };
  const spinTest = () => { if (!busy) spin(undefined, { test: true }); };

  if (loading) {
    return <div className="prize-page"><p className="prize-muted">{t("prize.loading")}</p></div>;
  }

  if (!user) {
    return (
      <div className="prize-page">
        <h1 className="prize-title">{t("prize.loginTitle")}</h1>
        <p className="prize-muted">{t("prize.loginBody")}</p>
        <Link className="prize-btn" to="/login">{t("prize.login")}</Link>
      </div>
    );
  }

  const pending = rewards.prizes.filter(
    (p) => prizeById(p.prizeId)?.special && !rewards.extras?.[p.code]
  );

  return (
    <div className="prize-page">
      <div className={`prize-layout${ended ? " is-ended" : ""}`}>
        <header className="prize-intro">
          <p className="prize-eyebrow">{t("prize.eyebrow")}</p>
          {/* "Thank you for your order" only when the page was opened for one. */}
          <h1 className="prize-title">{orderParam ? t("prize.title") : t("prize.wheelLabel")}</h1>
          <div className="prize-rule" />
          {!ended && <p className="prize-lead">{t("prize.lead")}</p>}
        </header>

        {ended ? (
          <section className="prize-ended">
            <h2 className="prize-ended-title">{t("prize.endedTitle")}</h2>
            <p className="prize-muted">{t("prize.endedBody", { date: dmy(PRIZE_WHEEL_UNTIL) })}</p>
          </section>
        ) : (
          <>
            {/* The wheel is a picture (aria-hidden). Everything it says is also
                real text: the "what can I win" list below, the slice buttons
                laid over it, and the announcement of the result. */}
            <PrizeWheel
              ref={wheelRef}
              winnerId={shownPrize?.id || null}
              tier={shownPrize?.tier || null}
              parkedIndex={parkedIndex}
            />

            <div className="prize-action">
              {myCredits.length > 0 && (
                <div className="prize-credits">
                  <p className="prize-count">{t("prize.creditsWaiting", { count: myCredits.length })}</p>
                  <button type="button" className="prize-btn prize-btn-solid" onClick={spinCredit} disabled={busy}>
                    {busy ? t("prize.spinning") : t("prize.spinCredit")}
                  </button>
                </div>
              )}

              {canSpin ? (
                <>
                  <button type="button" className="prize-btn prize-btn-solid" onClick={spinOrder} disabled={busy}>
                    {busy ? t("prize.spinning") : t("prize.spin")}
                  </button>
                  <p className="prize-count">{t("prize.orderReady", { order: selected.label || dateOf(selected.submittedAt) })}</p>
                </>
              ) : selected ? (
                <p className="prize-count">
                  {selected.prize ? t("prize.alreadySpun") : t("prize.errorOrderLate")}
                  {selected.prize && (
                    <span className="prize-next"><Link className="prize-link" to="/me#gifts">{t("prize.savedInMeLink")}</Link></span>
                  )}
                </p>
              ) : (
                <>
                  {orderParam && orders && <p className="prize-count prize-count-warn">{t("prize.errorOrderNotFound")}</p>}
                  {waiting.length > 0 ? (
                    <div className="prize-orders">
                      <p className="prize-count">{t("prize.ordersWaiting", { count: waiting.length })}</p>
                      <ul>
                        {waiting.map((o) => (
                          <li key={o.id}>
                            <span>
                              <strong>{o.label || t("prize.order")}</strong>
                              <small>{dateOf(o.submittedAt)}</small>
                            </span>
                            <Link className="prize-btn prize-btn-solid prize-btn-small" to={`/prize?order=${o.id}`}>
                              {t("prize.spin")}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : myCredits.length === 0 ? (
                    <>
                      <p className="prize-count">{t("prize.noOrders")}</p>
                      <Link className="prize-link" to="/register">{t("prize.toRegister")}</Link>
                    </>
                  ) : null}
                </>
              )}
              {testMode && (
                <div className="prize-test">
                  <button type="button" className="prize-btn prize-btn-small" onClick={spinTest} disabled={busy}>
                    {busy ? t("prize.spinning") : t("prize.test.button")}
                  </button>
                  <p className="prize-count">{t("prize.test.hint")}</p>
                </div>
              )}
              <p className="prize-until">{t("prize.until", { date: dmy(PRIZE_WHEEL_UNTIL) })}</p>
            </div>
          </>
        )}

        {/* Announced once, politely, when the answer arrives. */}
        <div className="prize-sr" role="status" aria-live="polite">
          {won ? t("prize.announce", { prize: explain(won.prize.id) || prizeName(won.prize.id, won.prize.label) }) : ""}
        </div>

        <div className="prize-result">
          {error && <p className="prize-error" role="alert">{`${t(`prize.${error.key}`)}${error.tail}`}</p>}
        </div>

        {!ended && (
          <details
            className="prize-can"
            open={canOpen}
            onToggle={(e) => setCanOpen(e.currentTarget.open)}
          >
            <summary>{t("prize.canWin")}</summary>
            <ul>
              {WHEEL.map((p) => (
                <li key={p.id}>
                  <strong>{t(`prize.items.${p.id}.short`)}</strong>
                  <span>{explain(p.id)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {showWin && won && <WinPopup won={won} onClose={() => setShowWin(false)} />}

      {pending.map((p) => (
        <ExtraForm
          key={p.code}
          prize={p}
          onDone={(extra) =>
            setRewards((r) => ({ ...r, extras: { ...r.extras, [p.code]: extra } }))
          }
        />
      ))}

      {!ended && <ReferralShare uid={user.uid} />}

      {/* TODO: legal review. A prize wheel tied to a purchase may count as a
          promotion under Israeli law and may need a published terms document
          (and possibly a permit). This is plain disclosure, not reviewed text.
          No percentages here: the odds are in /prize-terms, linked below. */}
      <section className="prize-small" aria-labelledby="prize-small-title">
        <h2 id="prize-small-title" className="prize-small-title">{t("prize.fine.title")}</h2>
        <ul>
          <li>{t("prize.fine.until", { date: dmy(PRIZE_WHEEL_UNTIL) })}</li>
          <li>{t("prize.fine.oncePerOrder")}</li>
          <li>{t("prize.fine.redeemLater")}</li>
          <li>{t("prize.fine.noCash")}</li>
          <li>{t("prize.fine.validity", { days: PRIZE_VALIDITY_DAYS })}</li>
          <li>{t("prize.fine.capped")}</li>
          <li>{t("prize.fine.confirm")}</li>
        </ul>
        <p><Link className="prize-link" to="/prize-terms">{t("prize.rulesLink")}</Link></p>
      </section>
    </div>
  );
}

/* ── Follow-ups for the two prizes that need the winner to choose ─────────── */

function ExtraForm({ prize, onDone }) {
  const kind = prizeById(prize.prizeId)?.special;
  // The details are filed under the prize DOCUMENT's id: the order id, or the credit id for a prize won by credit.
  const docId = prize.docId || prize.orderId;
  return (
    <section className="prize-card prize-form-card">
      <p className="prize-eyebrow">{prize.code}</p>
      {kind === "team" ? (
        <TeamForm orderId={docId} onDone={onDone} />
      ) : (
        <JackpotForm orderId={docId} onDone={onDone} />
      )}
    </section>
  );
}

const ERR_KEYS = { consent: "errConsent", count: "errIncomplete", incomplete: "errIncomplete", contact: "errContact", duplicate: "errDuplicate", same: "errSame" };

function TeamForm({ orderId, onDone }) {
  const { t } = useTranslation();
  const [friends, setFriends] = useState(() => Array.from({ length: 5 }, () => ({ name: "", contact: "" })));
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (i, field, value) =>
    setFriends((list) => list.map((f, n) => (n === i ? { ...f, [field]: value } : f)));

  const submit = async (e) => {
    e.preventDefault();
    const problem = validateTeam(friends, consent);
    if (problem) { setErr(t(`prize.team.${ERR_KEYS[problem]}`)); return; }
    setErr("");
    setSaving(true);
    try {
      const extra = {
        type: "team",
        friends: friends.map((f) => ({ name: f.name.trim(), contact: f.contact.trim() })),
        consent: true,
      };
      // The server validates it again and accepts it once; its answer is the last word.
      await saveExtra(orderId, extra);
      onDone(extra);
    } catch (e2) {
      setErr(
        e2?.code === "already-submitted" ? t("prize.team.errAlready")
          : ERR_KEYS[e2?.code] ? t(`prize.team.${ERR_KEYS[e2.code]}`)
          : t("prize.errorGeneric")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <h2 className="prize-won">{t("prize.team.title")}</h2>
      <p className="prize-muted">{t("prize.team.lead")}</p>
      {friends.map((f, i) => (
        <fieldset key={i} className="prize-friend">
          <legend>{t("prize.team.friend", { n: i + 1 })}</legend>
          <label>
            <span>{t("prize.team.name")}</span>
            <input type="text" value={f.name} autoComplete="off" onChange={(e) => set(i, "name", e.target.value)} />
          </label>
          <label>
            <span>{t("prize.team.contact")}</span>
            <input type="text" value={f.contact} autoComplete="off" dir="ltr" onChange={(e) => set(i, "contact", e.target.value)} />
          </label>
        </fieldset>
      ))}
      <label className="prize-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{t("prize.team.consent")}</span>
      </label>
      {err && <p className="prize-error" role="alert">{err}</p>}
      <button type="submit" className="prize-btn prize-btn-solid" disabled={saving}>
        {saving ? t("prize.team.sending") : t("prize.team.submit")}
      </button>
    </form>
  );
}

function JackpotForm({ orderId, onDone }) {
  const { t } = useTranslation();
  const [comps, setComps] = useState(null);
  const [video, setVideo] = useState("");
  const [pack, setPack] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let on = true;
    fetchCompetitions()
      .then((list) => { if (on) setComps(list.filter((c) => !hasEnded(c))); })
      .catch(() => { if (on) setComps([]); });
    return () => { on = false; };
  }, []);

  const byId = (id) => comps?.find((c) => c.id === id);

  const submit = async (e) => {
    e.preventDefault();
    const problem = validateJackpot(video, pack);
    if (problem) { setErr(t(`prize.jackpot.${problem === "same" ? "errSame" : "errIncomplete"}`)); return; }
    setErr("");
    setSaving(true);
    try {
      const pick = (id) => ({ id, label: competitionLabel(byId(id)) });
      const extra = { type: "jackpot", video: pick(video), pack: pick(pack) };
      await saveExtra(orderId, extra);
      onDone(extra);
    } catch (e2) {
      setErr(
        e2?.code === "already-submitted" ? t("prize.jackpot.errAlready")
          : e2?.code === "same" ? t("prize.jackpot.errSame")
          : e2?.code === "incomplete" ? t("prize.jackpot.errIncomplete")
          : t("prize.errorGeneric")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <h2 className="prize-won">{t("prize.jackpot.title")}</h2>
      <p className="prize-muted">{t("prize.jackpot.lead")}</p>
      {comps === null ? (
        <p className="prize-muted">{t("prize.loading")}</p>
      ) : comps.length < 2 ? (
        <p className="prize-muted">{t("prize.jackpot.noComps")}</p>
      ) : (
        <>
          {[["video", video, setVideo, pack], ["pack", pack, setPack, video]].map(([key, value, setValue, other]) => (
            <label key={key} className="prize-field">
              <span>{t(`prize.jackpot.${key}`)}</span>
              <select value={value} onChange={(e) => setValue(e.target.value)}>
                <option value="">{t("prize.jackpot.choose")}</option>
                {comps.map((c) => (
                  /* The other pick is not offered, so "not both in the same
                     competition" is enforced by the control and re-checked
                     in validateJackpot. */
                  <option key={c.id} value={c.id} disabled={c.id === other}>{competitionLabel(c)}</option>
                ))}
              </select>
            </label>
          ))}
          {err && <p className="prize-error" role="alert">{err}</p>}
          <button type="submit" className="prize-btn prize-btn-solid" disabled={saving}>
            {saving ? t("prize.jackpot.sending") : t("prize.jackpot.submit")}
          </button>
        </>
      )}
    </form>
  );
}
