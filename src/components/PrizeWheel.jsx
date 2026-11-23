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
import "../pages/prize.css";

const SLICE = 360 / WHEEL.length;
const R_RIM = 150;     // outer rim
const R_FACE = 132;    // the segments themselves
const R_HUB = 46;      // where the labels stop; the hub itself is a DOM element
                       // on top, so that it does not turn with the wheel
const C = 160;         // centre point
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

/**
 * Split a short label over at most two lines, as evenly as the words allow,
 * so that a two-word name fits the narrow end of a slice.
 */
function lines(label) {
  const words = String(label).split(" ");
  if (words.length < 2) return [label];
  let best = [label];
  let bestMax = Infinity;
  for (let k = 1; k < words.length; k += 1) {
    const pair = [words.slice(0, k).join(" "), words.slice(k).join(" ")];
    const max = Math.max(pair[0].length, pair[1].length);
    if (max < bestMax) { best = pair; bestMax = max; }
  }
  return best;
}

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
  const [phase, setPhase] = useState("idle"); // idle | windup | spinning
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

  useImperativeHandle(ref, () => ({
    async spinTo(index) {
      setPeek(null);
      /* Whole turns, then the middle of the winning slice under the marker at
         twelve o'clock. Measured forward from where the wheel already is, so a
         second spin continues rather than snapping back. */
      const target = 360 * 6 - (index * SLICE + SLICE / 2);
      const forward = (a) => a + (360 - (((a % 360) + 360) % 360)) + target;

      if (prefersReducedMotion()) {
        // No wind-up, no turns: land on the answer.
        setAngle(forward);
        return true;
      }
      // Wind-up: a short pull against the direction of travel. It costs 300ms
      // and it is most of what makes the spin feel thrown rather than played.
      setPhase("windup");
      setAngle((a) => a - 10);
      await wait(310);
      if (!alive.current) return false;
      setPhase("spinning");
      setAngle(forward);
      await wait(5500);
      if (!alive.current) return false;
      setPhase("idle");
      return true;
    },
  }), []);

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
                  className={`prize-wheel${phase === "windup" ? " is-windup" : ""}${phase === "spinning" ? " is-spinning" : ""}`}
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
                    const [lx, ly] = px(mid, (R_FACE + R_HUB) / 2 + 4);
                    const rows = lines(t(`prize.items.${prize.id}.short`));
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
                        <text
                          transform={`rotate(${rotation} ${lx} ${ly})`}
                          textAnchor="middle"
                          fontFamily="Georgia, serif"
                          fontSize="11.5"
                          fill={isWinner ? "var(--pz-win-label)" : isJackpot && !isPeek ? "var(--pz-on-jackpot)" : "var(--pz-label)"}
                          /* Letter-spacing breaks Hebrew/Arabic joining and
                             ordering in Safari's SVG text (letters come out
                             scrambled), so it applies to Latin text only. The
                             direction is set on the text itself, because a
                             rotated SVG <text> does not reliably inherit it. */
                          letterSpacing={rtlText ? undefined : "0.2"}
                          direction={rtlText ? "rtl" : "ltr"}
                          style={{ unicodeBidi: "isolate" }}
                        >
                          {rows.map((row, k) => (
                            <tspan
                              key={k}
                              x={lx}
                              y={ly}
                              dy={k === 0 ? `${0.35 - (rows.length - 1) * 0.55}em` : `${0.35 + 0.55 * (rows.length - 1)}em`}
                            >
                              {row}
                            </tspan>
                          ))}
                        </text>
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
                  className={`prize-hits${phase === "windup" ? " is-windup" : ""}${phase === "spinning" ? " is-spinning" : ""}`}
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
              ) : (
                <span>{t("prize.hint")}</span>
              )}
            </p>
    </>
  );
});

export default PrizeWheel;
