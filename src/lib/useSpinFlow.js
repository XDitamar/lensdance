// src/lib/useSpinFlow.js
//
// One spin, from the button to the popup, shared by /prize and the wheel on the
// home page so the two cannot drift apart:
//
//   start turning  ->  the server answers  ->  land on what it said  ->  show the win
//
// The server decides everything (who may spin, what was won); this only
// sequences it. The wheel starts turning the instant the button is pressed (the
// server call, a cold function especially, can take a second or two and a dead
// button feels broken), and lands wherever the answer says. If the server
// refuses, the wheel slows to a stop and the error is shown.

import { useCallback, useRef, useState } from "react";
import { requestSpin, spinErrorKey } from "./rewards";
import { wheelOpen } from "../config/prizes";

/**
 * @param {{ current: { spinTo(index: number): Promise<boolean> } | null }} wheelRef  a PrizeWheel ref
 * @param {{ onWon?: (result: object) => void, onError?: (key: string, err: Error) => void }} [options]
 * @returns {{ busy, won, showWin, setShowWin, error, setError, ended, setEnded, spin }}
 *   spin(source, { test }) where source is an order id or { creditId }
 */
export function useSpinFlow(wheelRef, { onWon, onError } = {}) {
  const [busy, setBusy] = useState(false);
  const [won, setWon] = useState(null);
  const [showWin, setShowWin] = useState(false);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(!wheelOpen());
  const inflight = useRef(false);

  const spin = useCallback(async (source, { test = false } = {}) => {
    if (inflight.current) return null;
    inflight.current = true;
    setBusy(true);
    setError("");
    setWon(null);
    setShowWin(false);
    // The wheel starts turning NOW, while the server is still being asked: the
    // call can take a second or two when the function is cold, and a button
    // that seems dead for that long feels broken.
    wheelRef.current?.begin?.();
    try {
      let result;
      try {
        result = await requestSpin(source, { test });
      } catch (err) {
        await wheelRef.current?.cancel?.();
        if (err?.code === "wheel-ended") setEnded(true);
        // The technical code stays in the console for whoever is debugging.
        console.warn("Spin failed:", err?.code || err);
        const key = spinErrorKey(err);
        // The catch-all message says nothing about the cause, so for that case
        // (and only that case) the short code goes at the end: a customer can
        // read it out to Alina, and Itamar sees what the server answered.
        const tail = key === "errorGeneric" && err?.code ? ` (${String(err.code).slice(0, 40)})` : "";
        setError({ key, tail });
        if (onError) onError(key, err);
        return null;
      }
      const finished = await wheelRef.current?.spinTo(result.index);
      if (finished === false) return null; // the page was left while it turned
      setWon(result);
      setShowWin(true);
      if (!result.test && onWon) onWon(result);
      return result;
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }, [wheelRef, onWon, onError]);

  return { busy, won, showWin, setShowWin, error, setError, ended, setEnded, spin };
}
