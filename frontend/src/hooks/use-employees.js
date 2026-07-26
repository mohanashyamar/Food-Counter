import { useQuery, useQueryClient } from "@tanstack/react-query";
import client from "../lib/api";

export const EMPLOYEES_QUERY_KEY = ["employees"];

export function useEmployees(options = {}) {
  return useQuery({
    queryKey: EMPLOYEES_QUERY_KEY,
    queryFn: async () => {
      const { data } = await client.get("/admin/employees");
      return Array.isArray(data) ? data : [];
    },
    ...options,
  });
}

export function useInvalidateEmployees() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: EMPLOYEES_QUERY_KEY });
}
