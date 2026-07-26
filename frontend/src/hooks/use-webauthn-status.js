import { useQuery, useQueryClient } from "@tanstack/react-query";
import client from "../lib/api";

export const WEBAUTHN_STATUS_KEY = ["webauthn-status"];
export const WEBAUTHN_CREDS_KEY = ["webauthn-credentials"];

export function useWebauthnStatus(options = {}) {
  return useQuery({
    queryKey: WEBAUTHN_STATUS_KEY,
    queryFn: async () => {
      const { data } = await client.get("/auth/webauthn/status");
      return data;
    },
    staleTime: 5 * 60_000,
    ...options,
  });
}

export function useWebauthnCredentials(enabled = true, options = {}) {
  return useQuery({
    queryKey: WEBAUTHN_CREDS_KEY,
    queryFn: async () => {
      const { data } = await client.get("/auth/webauthn/credentials");
      return Array.isArray(data) ? data : [];
    },
    enabled,
    staleTime: 60_000,
    ...options,
  });
}

export function useInvalidateWebauthn() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: WEBAUTHN_STATUS_KEY });
    queryClient.invalidateQueries({ queryKey: WEBAUTHN_CREDS_KEY });
  };
}
