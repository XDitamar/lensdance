// src/lib/wheelSources.js
//
// "Does this customer have a spin waiting?", for the places that are not the
// wheel page itself: the "the wheel is waiting" popup and the home page band.
//
// A spin comes from one of two sources: an ORDER that has not been spun yet, or
// an unused spin CREDIT (earned by bringing a friend, or given by the admin).
// Both end with the wheel (31.12.2026), so after it nothing is available. The
// server decides what may really be spun; this only helps the page know whether
// to offer it.
//
// The read is ONE cheap read per session: the orders, the prizes and the credits
// are fetched once after sign-in and kept in memory (not on every page change).

import { fetchCredits, fetchRewards, fetchWheelOrders, orderStates, spendableCredits } from "./rewards";

/**
 * Pure: what can be spun right now.
 * @returns {{ orders: object[], credits: object[], total: number, fingerprint: string }}
 *   `fingerprint` names every available spin ("o:<orderId>", "c:<creditId>"), sorted,
 *   so a popup can tell "the same spins as before" from "a NEW spin".
 */
export function availableSpins({ orders, prizes, credits, now = new Date() }) {
  const spinnable = orderStates(orders || [], prizes || [], now).filter((o) => o.spinnable);
  const spendable = spendableCredits(credits || [], now);
  const ids = [...spinnable.map((o) => `o:${o.id}`), ...spendable.map((c) => `c:${c.id}`)].sort();
  return { orders: spinnable, credits: spendable, total: ids.length, fingerprint: ids.join(",") };
}

/** Where "spin now" goes: that one order, or /prize when there is a choice (or a credit). */
export function spinLink({ orders, credits }) {
  if (orders.length === 1 && credits.length === 0) return `/prize?order=${orders[0].id}`;
  return "/prize";
}

/* ── one read per session ───────────────────────────────────────────────── */

let cache = { uid: null, promise: null };

/** Orders, prizes and credits of this customer, read once and remembered until reset. */
export function loadWheelSources(uid) {
  if (!uid) return Promise.resolve({ orders: [], prizes: [], credits: [] });
  if (cache.uid === uid && cache.promise) return cache.promise;
  const promise = Promise.all([
    fetchWheelOrders(uid).catch(() => []),
    fetchRewards(uid),
    fetchCredits(uid),
  ]).then(([orders, rewards, credits]) => ({ orders, prizes: rewards.prizes, credits }));
  cache = { uid, promise };
  return promise;
}

/** Forget what was read (after a spin, so the next look is fresh). */
export function resetWheelSources() {
  cache = { uid: null, promise: null };
}
