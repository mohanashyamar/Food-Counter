const DISMISS_KEY = "mr_pwa_install_dismissed";

export const isStandaloneDisplay = () => {
  if (typeof window === "undefined") return true;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  if (window.navigator.standalone === true) return true;
  return false;
};

export const isInstallPromptDismissed = () => {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
};

export const dismissInstallPrompt = () => {
  try {
    sessionStorage.setItem(DISMISS_KEY, "1");
  } catch {
    /* ignore */
  }
};

export const capturePwaEvent = (name, props = {}) => {
  try {
    window.posthog?.capture?.(name, props);
  } catch {
    /* analytics optional */
  }
};
