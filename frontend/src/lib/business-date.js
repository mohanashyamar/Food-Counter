import client from "./api";

/**
 * Canonical business-timezone calendar date from the backend (`GET /meta/today`).
 * @returns {Promise<string>} ISO date `YYYY-MM-DD`
 */
export async function fetchBusinessToday() {
  const { data } = await client.get("/meta/today");
  return data.date;
}

/**
 * Parse `YYYY-MM-DD` as a local calendar date (avoids UTC midnight day-shift).
 * @param {string} iso
 * @returns {Date}
 */
export function parseIsoDateLocal(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * True when the ISO date falls on Saturday or Sunday (local calendar).
 * @param {string} iso
 * @returns {boolean}
 */
export function isWeekendIso(iso) {
  const day = parseIsoDateLocal(iso).getDay();
  return day === 0 || day === 6;
}
