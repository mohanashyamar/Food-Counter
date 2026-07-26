/** Named springs — operational motion only: laneShift, confirm, enter. */

export const springSnappy = { type: "spring", stiffness: 420, damping: 28 };
export const springSoft = { type: "spring", stiffness: 280, damping: 26 };

/** 1 — meal-lane tab indicator */
export const laneShift = springSnappy;
export const mealTabTransition = laneShift;

/** 2 — kiosk full-surface confirm / reject */
export const confirmMotion = {
  initial: { opacity: 0.85, scale: 1.06 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
};
export const CONFIRM_HOLD_MS = 1400;

/** 3 — row / panel enter */
export const enterMotion = {
  initial: { y: 8, opacity: 0 },
  animate: { y: 0, opacity: 1 },
  exit: { opacity: 0 },
  transition: springSoft,
};
export const resultAppear = springSoft;

/** Prefer reduced motion: return false transition for Framer. */
export const useMotionSafe = (preferReduced) => (preferReduced ? { type: false } : undefined);
