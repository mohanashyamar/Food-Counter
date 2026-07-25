export const SCAN_DEDUP_WINDOW_MS = 2500;

/**
 * Returns true when a scanned value should be ignored because the same value
 * was processed within the dedup window.
 */
export const isDuplicateScan = (last, value, now, windowMs = SCAN_DEDUP_WINDOW_MS) => {
  if (!last || last.token !== value) return false;
  return now - last.ts < windowMs;
};
