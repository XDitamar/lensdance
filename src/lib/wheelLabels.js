// src/lib/wheelLabels.js
//
// How a prize's short name is laid out on a slice of the wheel. Pure, so every
// label in every language can be checked in a test.
//
// A slice gives a label about 80 units along the radius (hub edge to rim), which
// holds 14 characters on one row at the wheel's font size. Longer names go on
// two rows, split between words only.
//
// SAFARI. Its bidi pass runs across everything inside one SVG <text>, so rows
// that share a <text> (as <tspan>s) swap words and letters between each other.
// The wheel therefore draws every row as its own <text>, and wraps a
// right-to-left row in an isolate so that numbers and "%" stay where they belong.

export const ONE_ROW_MAX = 14;

const RLI = "⁧"; // right-to-left isolate
const PDI = "⁩"; // pop directional isolate

/** One row, or the two most even rows the words allow. A word is never cut. */
export function labelRows(label) {
  const text = String(label);
  const words = text.split(" ");
  if (text.length <= ONE_ROW_MAX || words.length < 2) return [text];
  let best = [text];
  let bestMax = Infinity;
  for (let k = 1; k < words.length; k += 1) {
    const pair = [words.slice(0, k).join(" "), words.slice(k).join(" ")];
    const max = Math.max(pair[0].length, pair[1].length);
    if (max < bestMax) { best = pair; bestMax = max; }
  }
  return best;
}

/** The text of a row as it goes into the SVG. */
export const isolateRow = (row, rtl) => (rtl ? `${RLI}${row}${PDI}` : row);

/**
 * Where each row sits across the radius, relative to the slice's middle line, in
 * the label's own frame (negative is above). Row 0 is always above row 1, on the
 * flipped slices too, because the offset is applied inside the rotated frame.
 */
export const rowOffsets = (count, lineHeight) =>
  Array.from({ length: count }, (_, k) => (k - (count - 1) / 2) * lineHeight);
