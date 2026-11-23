// src/config/features.js
//
// Things that are built but not switched on.
//
// A flag rather than commented-out blocks. Hiding a feature by commenting it
// out means editing four files in four ways, and switching it back on means
// finding all four again and hoping nothing was half-deleted in between —
// which is how a feature comes back subtly broken. One constant, one place,
// and every entry point reads it.

/**
 * The prize wheel: /prize, the settings row, the admin spin field, and the
 * spin credited when a deposit is marked paid.
 *
 * The /prize route in src/App.js is live while this is true. Switch both off
 * together if it ever has to be pulled again.
 */
export const PRIZE_WHEEL = true;
