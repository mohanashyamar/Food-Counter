import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import client from "../lib/api";

export const attendanceDayKey = (date) => ["attendance", date];
export const attendanceRangeKey = (dates) => ["attendance-range", ...(dates || [])];
export const ME_HISTORY_KEY = ["me-history"];

export function useAttendanceDay(date, options = {}) {
  return useQuery({
    queryKey: attendanceDayKey(date),
    queryFn: async () => {
      const { data } = await client.get(date === "today" || !date ? "/attendance/today" : `/attendance/${date}`);
      return data;
    },
    enabled: Boolean(date) || date === "today",
    ...options,
  });
}

export function useAttendanceToday(options = {}) {
  return useQuery({
    queryKey: attendanceDayKey("today"),
    queryFn: async () => {
      const { data } = await client.get("/attendance/today");
      return data;
    },
    ...options,
  });
}

export function useAttendanceRange(dates, options = {}) {
  const sorted = Array.isArray(dates) ? [...dates] : [];
  return useQuery({
    queryKey: attendanceRangeKey(sorted),
    queryFn: async () => {
      const results = await Promise.all(
        sorted.map((d) => client.get(`/attendance/${d}`).then((r) => r.data)),
      );
      return results;
    },
    enabled: sorted.length > 0,
    ...options,
  });
}

export function useMeHistory(options = {}) {
  return useQuery({
    queryKey: ME_HISTORY_KEY,
    queryFn: async () => {
      const { data } = await client.get("/me/history");
      return Array.isArray(data) ? data : [];
    },
    ...options,
  });
}

/**
 * Toggle attendance for a date; patches range cache and today cache.
 */
export function useToggleAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ date, currentlyIn }) => {
      if (currentlyIn) {
        await client.delete(`/attendance/${date}`);
        return { date, status: "out" };
      }
      await client.post(`/attendance/${date}`);
      return { date, status: "in" };
    },
    onMutate: async ({ date, currentlyIn }) => {
      await queryClient.cancelQueries({ queryKey: ["attendance-range"] });
      await queryClient.cancelQueries({ queryKey: attendanceDayKey(date) });
      await queryClient.cancelQueries({ queryKey: attendanceDayKey("today") });
      const previousRanges = queryClient.getQueriesData({ queryKey: ["attendance-range"] });
      const previousDay = queryClient.getQueryData(attendanceDayKey(date));
      const previousToday = queryClient.getQueryData(attendanceDayKey("today"));
      const nextStatus = currentlyIn ? "out" : "in";
      queryClient.setQueriesData({ queryKey: ["attendance-range"] }, (old) => {
        if (!Array.isArray(old)) return old;
        return old.map((d) => (d.date === date ? { ...d, status: nextStatus } : d));
      });
      if (previousDay?.date === date) {
        queryClient.setQueryData(attendanceDayKey(date), { ...previousDay, status: nextStatus });
      }
      if (previousToday?.date === date) {
        queryClient.setQueryData(attendanceDayKey("today"), { ...previousToday, status: nextStatus });
      }
      return { previousRanges, previousDay, previousToday, date };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx) return;
      ctx.previousRanges?.forEach(([key, data]) => queryClient.setQueryData(key, data));
      if (ctx.previousDay !== undefined) queryClient.setQueryData(attendanceDayKey(ctx.date), ctx.previousDay);
      if (ctx.previousToday !== undefined) queryClient.setQueryData(attendanceDayKey("today"), ctx.previousToday);
    },
    onSettled: (_data, _err, vars) => {
      queryClient.invalidateQueries({ queryKey: ["attendance-range"] });
      if (vars?.date) {
        queryClient.invalidateQueries({ queryKey: attendanceDayKey(vars.date) });
        queryClient.invalidateQueries({ queryKey: attendanceDayKey("today") });
      }
    },
  });
}
