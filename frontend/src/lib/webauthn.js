/** Browser WebAuthn helpers (base64url + create/get). */

const PASSKEY_HINT_KEY = "mr_passkey_hint";
const PASSKEY_DISMISS_KEY = "mr_passkey_dismiss";

export const bufferToBase64Url = (buffer) => {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer || buffer);
  let str = "";
  bytes.forEach((b) => {
    str += String.fromCharCode(b);
  });
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

export const base64UrlToBuffer = (value) => {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
};

export const isWebAuthnSupported = () => {
  return typeof window !== "undefined"
    && !!window.PublicKeyCredential
    && typeof navigator.credentials?.create === "function"
    && typeof navigator.credentials?.get === "function";
};

/** Browsers only expose platform biometrics in a secure context (HTTPS or localhost). */
export const isSecureWebAuthnContext = () => {
  return typeof window !== "undefined" && window.isSecureContext === true;
};

export const getPasskeyHintEmail = () => {
  try {
    return localStorage.getItem(PASSKEY_HINT_KEY) || "";
  } catch {
    return "";
  }
};

export const setPasskeyHintEmail = (email) => {
  try {
    if (email) localStorage.setItem(PASSKEY_HINT_KEY, email.toLowerCase());
    else localStorage.removeItem(PASSKEY_HINT_KEY);
  } catch {
    /* ignore */
  }
};

export const isPasskeyPromptDismissed = (userId) => {
  try {
    return localStorage.getItem(`${PASSKEY_DISMISS_KEY}:${userId}`) === "1";
  } catch {
    return false;
  }
};

export const dismissPasskeyPrompt = (userId) => {
  try {
    localStorage.setItem(`${PASSKEY_DISMISS_KEY}:${userId}`, "1");
  } catch {
    /* ignore */
  }
};

const reviveCreationOptions = (options) => {
  const next = { ...options };
  next.challenge = base64UrlToBuffer(options.challenge);
  next.user = {
    ...options.user,
    id: base64UrlToBuffer(options.user.id),
  };
  if (Array.isArray(options.excludeCredentials)) {
    next.excludeCredentials = options.excludeCredentials.map((c) => ({
      ...c,
      id: base64UrlToBuffer(c.id),
    }));
  }
  return next;
};

const reviveRequestOptions = (options) => {
  const next = { ...options };
  next.challenge = base64UrlToBuffer(options.challenge);
  if (Array.isArray(options.allowCredentials)) {
    next.allowCredentials = options.allowCredentials.map((c) => ({
      ...c,
      id: base64UrlToBuffer(c.id),
    }));
  }
  return next;
};

export const serializeCredential = (credential) => {
  const response = credential.response;
  const out = {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
    response: {},
  };
  if (credential.authenticatorAttachment) {
    out.authenticatorAttachment = credential.authenticatorAttachment;
  }
  if (response.clientDataJSON) {
    out.response.clientDataJSON = bufferToBase64Url(response.clientDataJSON);
  }
  if (response.attestationObject) {
    out.response.attestationObject = bufferToBase64Url(response.attestationObject);
  }
  if (response.authenticatorData) {
    out.response.authenticatorData = bufferToBase64Url(response.authenticatorData);
  }
  if (response.signature) {
    out.response.signature = bufferToBase64Url(response.signature);
  }
  if (response.userHandle) {
    out.response.userHandle = bufferToBase64Url(response.userHandle);
  }
  if (typeof response.getTransports === "function") {
    out.response.transports = response.getTransports();
  }
  return out;
};

export const createPasskey = async (publicKeyOptions, { signal } = {}) => {
  const credential = await navigator.credentials.create({
    publicKey: reviveCreationOptions(publicKeyOptions),
    signal,
  });
  if (!credential) {
    throw new Error("Passkey creation was cancelled");
  }
  return serializeCredential(credential);
};

export const getPasskey = async (publicKeyOptions) => {
  const credential = await navigator.credentials.get({
    publicKey: reviveRequestOptions(publicKeyOptions),
  });
  if (!credential) {
    throw new Error("Passkey sign-in was cancelled");
  }
  return serializeCredential(credential);
};
