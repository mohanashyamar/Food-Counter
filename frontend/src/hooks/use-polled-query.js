import { useQuery } from "@tanstack/react-query";

const DEFAULT_POLL_MS = 8000;

/**
 * useQuery wrapper for background-safe polling.
 * Pauses refetch while the document tab is hidden (React Query default).
 *
 * @param {import("@tanstack/react-query").UseQueryOptions} options
 */
export function usePolledQuery({
  refetchInterval = DEFAULT_POLL_MS,
  refetchIntervalInBackground = false,
  ...options
}) {
  return useQuery({
    refetchInterval,
    refetchIntervalInBackground,
    ...options,
  });
}
