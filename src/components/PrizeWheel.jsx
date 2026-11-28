// src/components/PrizeWheel.jsx
//
// The wheel itself: the picture, the slice buttons laid over it, the hub, the
// line that says what the looked-at slice is, and the spin ANIMATION. It decides
// nothing. A page asks the `spin` Cloud Function, is told which slice won, and
// calls `ref.current.spinTo(index)`; what the animation shows and what the
// customer actually won cannot come apart. Used by /prize and by the wheel on
// the home page (it was extracted from PrizePage, not copied).
//
// It renders two siblings (the stage column and the peek line) so that
// /prize's grid areas keep working; elsewhere wrap it in a plain column.
//
// ODDS ARE NOT SHOWN here: no percentages, no "rare" or "common" wording.

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { WHEEL } from "../lib/rewards";
import { isolateRow, labelRows, rowOffsets } from "../lib/wheelLabels";
import "../pages/prize.css";

const SLICE = 360 / WHEEL.length;
const R_RIM = 150;     // outer rim
const R_FACE = 132;    // the segments themselves
const C = 160;         // centre point
const FONT = 10;       // label size, in viewBox units (see lib/wheelLabels.js)
const LINE = 11;       // distance between the two rows of a long label
const R_LABEL = 88;    // the middle of a label: clear of the hub (45) and the rim
const rad = (deg) => ((deg - 90) * Math.PI) / 180;
const px = (deg, r) => [C + r * Math.cos(rad(deg)), C + r * Math.sin(rad(deg))];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The pegs around the rim, what a pointer would tick against. */
const PEGS = Array.from({ length: 24 }, (_, i) => (i * 360) / 24);

/**
 * A wedge as a clip-path polygon, in % of the wheel's box, so that a plain
 * <button> can be exactly one slice (clipping also clips where it can be
 * tapped). The face is R_FACE of a 320-unit box.
 */
const wedge = (i) => {
  const r = (R_FACE / 320) * 100;
  const pts = [[50, 50]];
  for (let k = 0; k <= 4; k += 1) {
    const deg = i * SLICE + (SLICE * k) / 4;
    pts.push([50 + r * Math.sin((deg * Math.PI) / 180), 50 - r * Math.cos((deg * Math.PI) / 180)]);
  }
  return `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(",")})`;
};
const WEDGES = WHEEL.map((_, i) => wedge(i));

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * props
 *   winnerId     the prize id to light up (the one just won), or null
 *   tier         that prize's tier, for how much the reveal glows
 *   parkedIndex  rest on this slice without animating (an order spun earlier), or -1
 *   onBusyChange called with true when the wheel starts turning and false when it stops
 * ref
 *   spinTo(index) -> Promise<boolean>   turns until slice `index` is under the pointer;
 *                                       resolves false if the wheel was unmounted meanwhile
 */
const PrizeWheel = forwardRef(function PrizeWheel({ winnerId = null, tier = null, parkedIndex = -1, onBusyChange }, ref) {
  const { t, i18n } = useTranslation();
  const [angle, setAngle] = useState(0);
  const [phase, setPhase] = useState("idle"); // idle | windup | waiting | spinning | stopping
  /* The angle the wheel is heading for, and the waiting spin's start, so the
     live angle can be worked out while it turns (see liveAngle). */
  const angleRef = useRef(0);
  const waitRef = useRef(null);   // { t0, from, turns, ms } once the waiting spin runs
  const beginRef = useRef(null);  // the promise of begin(), so spinTo can wait for the wind-up
  useEffect(() => { angleRef.current = angle; }, [angle]);
  /* The slice being looked at (hovered, tapped or focused). */
  const [peek, setPeek] = useState(null);
  /* Which slice holds the single tab stop (arrow keys move it). */
  const [rove, setRove] = useState(0);
  /* The mark in the hub. If the file is not in public/ the wordmark takes its
     place: a missing asset should cost a logo, not leave a hole in the middle
     of the wheel. */
  const [logoOk, setLogoOk] = useState(true);
  const alive = useRef(true);
  const hitRefs = useRef([]);

  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { if (onBusyChange) onBusyChange(phase !== "idle"); }, [phase, onBusyChange]);

  const rtlText = ["he", "iw", "ar"].includes(String(i18n.language || "").slice(0, 2));
  const explain = useCallback((id) => t(`prize.items.${id}.explain`, { defaultValue: "" }), [t]);

  /* An order that was spun before is parked on its prize, so the wheel and the
     page agree on a reload: the angle that puts that slice under the pointer. */
  useEffect(() => {
    if (parkedIndex >= 0 && phase === "idle") setAngle(-(parkedIndex * SLICE + SLICE / 2));
  }, [parkedIndex, phase]);

  /* Where the wheel is RIGHT NOW. While it turns linearly (the waiting spin) that
     is plain arithmetic on the start time, so there is no need to read it back
     from the DOM; otherwise it is simply the angle it was sent to. */
  const liveAngle = () => {
    const w = waitRef.current;
    if (!w) return angleRef.current;
    const done = Math.min(1, (performance.now() - w.t0) / w.ms);
    return w.from + w.turns * 360 * done;
  };

  useImperativeHandle(ref, () => ({
    /* Called the moment the button is pressed, BEFORE the server has answered:
       a short wind-up, then the wheel spins fast and steadily until spinTo() or
       cancel() takes over. The server call (a cold Cloud Function can take a
       second or two) happens behind the motion instead of in front of it, so
       the button feels instant. The wheel still decides nothing: where it lands
       is whatever spinTo() is told. */
    begin() {
      if (prefersReducedMotion() || beginRef.current) return beginRef.current;
      setPeek(null);
      const run = async () => {
        const from = angleRef.current - 10;
        setPhase("windup");
        setAngle(from);
        await wait(310);
        if (!alive.current) return;
        const turns = 8;
        const ms = 8000;
        waitRef.current = { t0: performance.now(), from, turns, ms };
        setPhase("waiting");
        setAngle(from + turns * 360);
      };
      beginRef.current = run();
      return beginRef.current;
    },

    /* The server said no: stop the waiting spin with a short slowdown instead of
       leaving it turning or snapping it still. */
    async cancel() {
      if (beginRef.current) await beginRef.current;
      beginRef.current = null;
      if (!alive.current) return;
      if (!waitRef.current) { setPhase("idle"); return; }
      const live = liveAngle();
      waitRef.current = null;
      setPhase("stopping");
      setAngle(live + 60);
      await wait(750);
      if (!alive.current) return;
      setPhase("idle");
    },

    async spinTo(index) {
      setPeek(null);
      /* Whole turns, then the middle of the winning slice under the marker at
         twelve o'clock. Measured forward from where the wheel is now, so it
         continues rather than snapping back. */
      const target = 360 * 5 - (index * SLICE + SLICE / 2);
      const forward = (a) => a + (360 - (((a % 360) + 360) % 360)) + target;

      if (prefersReducedMotion()) {
        // No wind-up, no turns: land on the answer.
        setAngle(forward);
        return true;
      }
      if (beginRef.current) {
        await beginRef.current; // the wind-up (300 ms) is already running; let it finish
      } else {
        // Nobody called begin(): do the wind-up here, as before.
        const from = angleRef.current - 10;
        setPhase("windup");
        setAngle(from);
        await wait(310);
      }
      if (!alive.current) return false;
      const from = liveAngle();
      waitRef.current = null;
      beginRef.current = null;
      setPhase("spinning");
      setAngle(forward(from));
      await wait(5500);
      if (!alive.current) return false;
      setPhase("idle");
      return true;
    },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  /* Arrow keys move between slices (one tab stop for the whole wheel, not
     eleven). Right/Down go forward, Left/Up back, in any text direction. */
  const onHitKey = (e, i) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (i + step + WHEEL.length) % WHEEL.length;
    setRove(next);
    hitRefs.current[next]?.focus();
  };

  const peeked = peek !== null ? WHEEL[peek] : null;

  return (
    <>
            <div className="prize-stagecol">
              <div className={`prize-stage${winnerId ? ` is-won tier-${tier || "common"}` : ""}`}>
                <svg
                  className="prize-pointer"
                  width="26" height="34" viewBox="0 0 26 34" aria-hidden="true"
                >
                  <path d="M13 33 L3 11 A11 11 0 1 1 23 11 Z" fill="var(--pz-deep)" />
                  <circle cx="13" cy="11" r="4" fill="var(--pz-bg)" />
                </svg>

                <svg
                  className={`prize-wheel${phase !== "idle" ? ` is-${phase}` : ""}`}
                  viewBox="0 0 320 320"
                  style={{ transform: `rotate(${angle}deg)` }}
                  aria-hidden="true"
                  focusable="false"
                >
                  <circle cx={C} cy={C} r={R_RIM} fill="var(--pz-rim)" stroke="var(--pz-camel)" strokeWidth="1" />
                  <circle cx={C} cy={C} r={R_FACE + 8} fill="none" stroke="var(--pz-camel)" strokeWidth="0.75" opacity="0.5" />

                  {PEGS.map((deg) => {
                    const [x, y] = px(deg, (R_RIM + R_FACE) / 2 + 3);
                    return <circle key={deg} cx={x} cy={y} r="2.1" fill="var(--pz-camel)" opacity="0.65" />;
                  })}

                  {WHEEL.map((prize, i) => {
                    const start = i * SLICE;
                    const end = start + SLICE;
                    const [x1, y1] = px(start, R_FACE);
                    const [x2, y2] = px(end, R_FACE);
                    const mid = start + SLICE / 2;
                    const isWinner = winnerId === prize.id;
                    const isPeek = peek === i && !isWinner;
                    const isJackpot = prize.tier === "jackpot";
                    // Labels run along the radius. Flipped on the left half so no
                    // word is ever read upside down.
                    const flip = mid > 180;
                    const rotation = flip ? mid + 90 : mid - 90;
                    const [lx, ly] = px(mid, R_LABEL);
                    const rows = labelRows(t(`prize.items.${prize.id}.short`));
                    const offsets = rowOffsets(rows.length, LINE);
                    /* Eleven slices is odd, so strict alternation would put two
                       of the same linen side by side where the wheel closes. The
                       jackpot takes that seat in a deep brown: it is also the
                       one slice that should be easy to find. */
                    const fill = isJackpot
                      ? "var(--pz-jackpot)"
                      : i % 2 === 0 ? "var(--pz-slice-a)" : "var(--pz-slice-b)";
                    return (
                      <g key={prize.id}>
                        <path
                          className={`prize-slice${isWinner ? " is-winner" : ""}${isPeek ? " is-peek" : ""}`}
                          d={`M${C} ${C} L${x1} ${y1} A${R_FACE} ${R_FACE} 0 0 1 ${x2} ${y2} Z`}
                          fill={isWinner || isPeek ? undefined : fill}
                          stroke="var(--pz-camel)"
                          strokeWidth="0.6"
                        />
                        {/* One <text> per row, never <tspan>s: Safari reorders
                            bidi text across everything inside one <text>. */}
                        {rows.map((row, k) => (
                          <text
                            key={k}
                            x={lx}
                            y={ly + offsets[k]}
                            dy="0.35em"
                            transform={`rotate(${rotation} ${lx} ${ly})`}
                            textAnchor="middle"
                            fontFamily="Georgia, serif"
                            fontSize={FONT}
                            fill={isWinner ? "var(--pz-win-label)" : isJackpot && !isPeek ? "var(--pz-on-jackpot)" : "var(--pz-label)"}
                            /* Letter-spacing breaks Hebrew/Arabic joining in
                               Safari's SVG text, so it is for the rest only. The
                               direction is set on the text itself, because a
                               rotated SVG <text> does not reliably inherit it. */
                            letterSpacing={rtlText ? undefined : "0.2"}
                            direction={rtlText ? "rtl" : "ltr"}
                          >
                            {isolateRow(row, rtlText)}
                          </text>
                        ))}
                      </g>
                    );
                  })}

                  <circle cx={C} cy={C} r={R_FACE} fill="none" stroke="var(--pz-camel)" strokeWidth="1" />
                </svg>

                {/* One transparent button per slice, turning with the wheel
                    (same angle, same transition), so a slice can be tapped,
                    hovered or reached with the keyboard wherever it stopped.
                    While it is spinning they are switched off. */}
                <div
                  className={`prize-hits${phase !== "idle" ? ` is-${phase}` : ""}`}
                  style={{ transform: `rotate(${angle}deg)` }}
                  role="group"
                  aria-label={t("prize.canWin")}
                >
                  {WHEEL.map((prize, i) => (
                    <button
                      key={prize.id}
                      type="button"
                      ref={(el) => { hitRefs.current[i] = el; }}
                      className="prize-hit"
                      style={{ clipPath: WEDGES[i] }}
                      disabled={phase !== "idle"}
                      tabIndex={rove === i ? 0 : -1}
                      aria-label={`${t(`prize.items.${prize.id}.short`)}. ${explain(prize.id)}`}
                      onClick={() => { setPeek(i); setRove(i); }}
                      onMouseEnter={() => setPeek(i)}
                      onMouseLeave={() => setPeek(null)}
                      onFocus={() => { setPeek(i); setRove(i); }}
                      onBlur={() => setPeek((p) => (p === i ? null : p))}
                      onKeyDown={(e) => onHitKey(e, i)}
                    />
                  ))}
                </div>

                {/* A maker's mark is the still point a wheel turns around, not
                    another thing being flung about: it sits OUTSIDE the turning
                    layers, on top. */}
                <div className="prize-hub" aria-hidden="true">
                  {logoOk ? (
                    <>
                      <img className="prize-logo-light" src="/logo-hub.png" alt=""
                           onError={() => setLogoOk(false)} />
                      <img className="prize-logo-dark" src="/logo-hub-white.png" alt="" />
                    </>
                  ) : (
                    <span className="prize-hub-word">LENS<br />DANCE</span>
                  )}
                </div>
              </div>

            </div>

            <p className={`prize-peek${peeked ? " has-peek" : ""}`}>
              {peeked ? (
                <>
                  <strong>{t(`prize.items.${peeked.id}.short`)}</strong>
                  <span>{explain(peeked.id)}</span>
                </>
              ) : null}
            </p>
    </>
  );
});

export default PrizeWheel;
