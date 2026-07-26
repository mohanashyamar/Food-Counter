import React, { useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { CheckCircle2, Lock, CalendarX2, Building2 } from "lucide-react";
import { toast } from "sonner";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";
import { useAttendanceRange, useToggleAttendance } from "../hooks/use-attendance";
import { enterMotion } from "../lib/motion";

export default function EmployeeUpcoming() {
  const preferReduced = useReducedMotion();
  const [dateRange, setDateRange] = useState([]);
  const { data: days = [], isLoading: loading, refetch } = useAttendanceRange(dateRange);
  const toggleMut = useToggleAttendance();

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => {
        const base = parseIsoDateLocal(today);
        setDateRange(Array.from({ length: 7 }, (_, i) => format(addDays(base, i), "yyyy-MM-dd")));
      })
      .catch(() => {});
  }, []);

  const busyDate = toggleMut.isPending ? toggleMut.variables?.date : null;

  const toggle = async (d) => {
    const isIn = d.status === "in";
    try {
      await toggleMut.mutateAsync({ date: d.date, currentlyIn: isIn });
      toast.success(`${isIn ? "Marked not in" : "Marked in"} for ${format(parseISO(d.date), "EEE, d MMM")}`);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    }
  };

  const lockLabel = (d) => (d.lock_reason === "holiday" ? "Holiday" : d.lock_reason === "past" ? "Past" : "Closed");

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 lg:py-10" data-testid="employee-upcoming-page">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="font-semibold">Upcoming</h1>
        <div className="w-full sm:w-auto"><BulkRegisterDialog onDone={() => refetch()} /></div>
      </div>
      {loading && (
        <div className="space-y-0 divide-y border-y border-border" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-4">
              <Skeleton className="size-10 rounded-sm" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-2.5 w-1/4" />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="space-y-0 divide-y border-y border-border">
        {days.map((d) => {
          const isIn = d.status === "in";
          return (
            <motion.div
              key={d.date}
              className="flex items-center justify-between gap-3 py-4"
              initial={preferReduced ? false : enterMotion.initial}
              animate={enterMotion.animate}
              transition={preferReduced ? { duration: 0 } : enterMotion.transition}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 border border-border bg-card grid place-items-center shrink-0 rounded-sm">
                  <Building2 size={18} className="text-primary" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-medium">{format(parseISO(d.date), "EEE, d MMM")}</div>
                  <div className="text-xs text-muted-foreground">
                    {d.is_holiday ? (
                      <span className="inline-flex items-center gap-1"><CalendarX2 size={12} /> Holiday</span>
                    ) : isIn ? (
                      <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 size={12} /> In office</span>
                    ) : (
                      "Not counted"
                    )}
                  </div>
                </div>
              </div>
              {d.can_declare ? (
                <Button
                  size="sm"
                  variant={isIn ? "outline" : "default"}
                  className="min-h-11"
                  disabled={busyDate === d.date}
                  onClick={() => toggle(d)}
                  data-testid={`upcoming-${d.date}-toggle`}
                >
                  {busyDate === d.date ? "…" : isIn ? "Mark out" : "Mark in"}
                </Button>
              ) : (
                <Badge variant="exception" className="gap-1"><Lock size={12} /> {lockLabel(d)}</Badge>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
