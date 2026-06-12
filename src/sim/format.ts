// Number formatting for very large magnitudes.
// Strategy: small numbers shown plainly; then short-scale suffixes; then a
// long table of three-letter scientific suffixes; then full scientific
// notation past ~1e303. Tuned to stay legible in a typographic UI.

const SUFFIXES = [
  "", "k", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc",
  "UDc", "DDc", "TDc", "QaDc", "QiDc", "SxDc", "SpDc", "OcDc", "NoDc", "Vg",
  "UVg", "DVg", "TVg", "QaVg", "QiVg", "SxVg", "SpVg", "OcVg", "NoVg", "Tg",
  "UTg", "DTg", "TTg", "QaTg", "QiTg", "SxTg", "SpTg", "OcTg", "NoTg", "Qd",
  "UQd", "DQd", "TQd", "QaQd", "QiQd", "SxQd", "SpQd", "OcQd", "NoQd", "Qq",
];

/**
 * Format a number for display.
 * @param n the value
 * @param decimals decimal places for the mantissa (default 2)
 */
export function fmt(n: number, decimals = 2): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "0";
  if (!Number.isFinite(n)) return "∞";
  if (n < 0) return "-" + fmt(-n, decimals);
  if (n === 0) return "0";

  // Plain integers below 1000 read better without a suffix.
  if (n < 1000) {
    if (n < 1) return n.toFixed(Math.min(decimals + 1, 4)).replace(/\.?0+$/, "");
    if (Number.isInteger(n)) return n.toString();
    return n.toFixed(decimals).replace(/\.?0+$/, "");
  }

  const exp = Math.floor(Math.log10(n));
  const tier = Math.floor(exp / 3);

  if (tier < SUFFIXES.length) {
    const scaled = n / Math.pow(1000, tier);
    const d = scaled >= 100 ? 1 : decimals;
    return scaled.toFixed(d).replace(/\.?0+$/, "") + SUFFIXES[tier];
  }

  // Scientific fallback for the truly cosmic.
  const mantissa = n / Math.pow(10, exp);
  return mantissa.toFixed(2) + "e" + exp;
}

/** Format an integer count (no decimals unless huge). */
export function fmtInt(n: number): string {
  if (n < 1000) return Math.floor(n).toString();
  return fmt(n, 2);
}

/** Format a 0..1 ratio as a percentage string. */
export function pct(ratio: number, decimals = 1): string {
  return (ratio * 100).toFixed(decimals) + "%";
}

/** Format a per-second rate with a sign. */
export function fmtRate(n: number): string {
  const s = fmt(Math.abs(n), 2);
  if (n > 0) return "+" + s;
  if (n < 0) return "-" + s;
  return s;
}

/** Format a duration in seconds as a human string. */
export function fmtTime(seconds: number): string {
  if (seconds < 1) return "moments";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const m = Math.floor(seconds / 60);
  if (seconds < 3600) return `${m}m ${Math.floor(seconds % 60)}s`;
  const h = Math.floor(seconds / 3600);
  if (seconds < 86400) return `${h}h ${Math.floor((seconds % 3600) / 60)}m`;
  const d = Math.floor(seconds / 86400);
  return `${d}d ${Math.floor((seconds % 86400) / 3600)}h`;
}
