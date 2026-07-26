import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import client from "./api";
import { createPasskey, getPasskey, setPasskeyHintEmail } from "./webauthn";

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("mr_user") || "null"); } catch { return null; }
  });
  const [loading, setLoading] = useState(true);
  const [bootstrapped, setBootstrapped] = useState(false);

  const persistUser = useCallback((u) => {
    if (u) localStorage.setItem("mr_user", JSON.stringify(u));
    else localStorage.removeItem("mr_user");
    setUser(u);
  }, []);

  const applyAuthPayload = useCallback((data, email) => {
    const next = {
      id: data.id,
      name: data.name,
      role: data.role,
      must_reset_password: data.must_reset_password,
      must_complete_setup: Boolean(data.must_complete_setup),
      mfa_required: Boolean(data.mfa_required),
      email: email || null,
    };
    persistUser(next);
    return data;
  }, [persistUser]);

  const login = useCallback(async (email, password) => {
    setLoading(true);
    try {
      const { data } = await client.post("/auth/login", { email, password });
      const payload = applyAuthPayload(data, email);
      try {
        const { data: status } = await client.get("/auth/webauthn/status");
        if (status.enabled) {
          const { data: creds } = await client.get("/auth/webauthn/credentials");
          if (Array.isArray(creds) && creds.length > 0) {
            setPasskeyHintEmail(email);
          }
        }
      } catch {
        /* passkeys optional */
      }
      return payload;
    } finally { setLoading(false); }
  }, [applyAuthPayload]);

  const completeSetup = useCallback(async ({ email, new_password, name }) => {
    setLoading(true);
    try {
      const { data } = await client.post("/auth/complete-setup", {
        email,
        new_password,
        name: name || undefined,
      });
      return applyAuthPayload(data, email);
    } finally {
      setLoading(false);
    }
  }, [applyAuthPayload]);

  const loginWithPasskey = useCallback(async (email) => {
    setLoading(true);
    try {
      const normalized = email.trim().toLowerCase();
      const { data: optPayload } = await client.post("/auth/webauthn/login/options", { email: normalized });
      const assertion = await getPasskey(optPayload.options);
      const { data } = await client.post("/auth/webauthn/login/verify", {
        challenge_id: optPayload.challenge_id,
        email: normalized,
        credential: assertion,
      });
      setPasskeyHintEmail(normalized);
      return applyAuthPayload(data, normalized);
    } finally {
      setLoading(false);
    }
  }, [applyAuthPayload]);

  const enrollPasskey = useCallback(async (deviceLabel, { signal } = {}) => {
    const { data: optPayload } = await client.post("/auth/webauthn/register/options");
    const attestation = await createPasskey(optPayload.options, { signal });
    if (signal?.aborted) {
      const err = new Error("Passkey enrollment aborted");
      err.name = "AbortError";
      throw err;
    }
    const { data } = await client.post("/auth/webauthn/register/verify", {
      challenge_id: optPayload.challenge_id,
      device_label: deviceLabel,
      credential: attestation,
    });
    if (user?.email) setPasskeyHintEmail(user.email);
    return data;
  }, [user?.email]);

  const listPasskeys = useCallback(async () => {
    const { data } = await client.get("/auth/webauthn/credentials");
    return data;
  }, []);

  const revokePasskey = useCallback(async (credentialId) => {
    await client.delete(`/auth/webauthn/credentials/${credentialId}`);
  }, []);

  const verifyMfa = useCallback(async (code) => {
    const { data } = await client.post("/auth/mfa/verify", { code });
    return applyAuthPayload(data, user?.email);
  }, [applyAuthPayload, user?.email]);

  const firstLogin = useCallback(async (email, temp_password, new_password) => {
    const { data } = await client.post("/auth/first-login", { email, temp_password, new_password });
    return applyAuthPayload(data, email);
  }, [applyAuthPayload]);

  const resetPassword = useCallback(async (token, new_password) => {
    const { data } = await client.post("/auth/reset-password", { token, new_password });
    return applyAuthPayload(data, null);
  }, [applyAuthPayload]);

  const logout = useCallback(async () => {
    try {
      await client.post("/auth/logout");
    } catch {
      /* session may already be gone */
    }
    localStorage.removeItem("mr_user");
    localStorage.removeItem("mr_token");
    setUser(null);
    window.location.href = "/login";
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      try {
        const { data } = await client.get("/auth/me");
        if (cancelled) return;
        persistUser({
          id: data.id,
          name: data.name,
          role: data.role,
          must_reset_password: !data.password_set && !data.must_complete_setup,
          must_complete_setup: Boolean(data.must_complete_setup),
          mfa_required: Boolean(data.mfa_enabled && !data._mfa_verified && !data.must_complete_setup),
          email: data.email,
        });
      } catch {
        if (!cancelled) persistUser(null);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setBootstrapped(true);
        }
      }
    };
    bootstrap();
    return () => { cancelled = true; };
  }, [persistUser]);

  return (
    <Ctx.Provider value={{
      user,
      loading,
      bootstrapped,
      login,
      loginWithPasskey,
      enrollPasskey,
      listPasskeys,
      revokePasskey,
      firstLogin,
      resetPassword,
      completeSetup,
      logout,
      verifyMfa,
      persistUser,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
