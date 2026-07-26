import React, { useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { CheckCircle2, Lock, CalendarX2, Building2, XCircle, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { fetchBusinessToday, isWeekendIso, parseIsoDateLocal } from "../lib/business-date";
import { useAttendanceRange, useToggleAttendance } from "../hooks/use-attendance";
import { enterMotion } from "../lib/motion";

export default function EmployeeUpcoming() {
  const preferReduced = useReducedMotion();
  const [dateRange, setDateRange] = useState([]);
  const { data: days = [], isLoading: loading, refetch } = useAttendanceRange(dateRange);
  const toggleMut = useToggleAttendance();
  const [pending, setPending] = useState(null);

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => {
        const base = parseIsoDateLocal(today);
        setDateRange(Array.from({ length: 7 }, (_, i) => format(addDays(base, i), "yyyy-MM-dd")));
      })
      .catch(() => {});
  }, []);

  const busyDate = toggleMut.isPending ? toggleMut.variables?.date : null;

  const requestChoice = (d, declareIn) => {
    const weekend = isWeekendIso(d.date) || d.lock_reason === "weekend";
    if (!d.can_declare || weekend) return;
    const isIn = d.status === "in";
    const isOut = d.status === "out";
    if (declareIn && isIn) return;
    if (!declareIn && isOut) return;
    if (!declareIn && isIn && d.can_mark_out === false) {
      toast.error("You already collected that day — ask an admin to correct attendance.");
      return;
    }
    setPending({ day: d, declareIn });
  };

  const confirmChoice = async () => {
    if (!pending) return;
    const { day: d, declareIn } = pending;
    setPending(null);
    try {
      await toggleMut.mutateAsync({ date: d.date, declareIn });
      toast.success(
        `${declareIn ? "Coming in" : "Not coming"} — ${format(parseISO(d.date), "EEE, d MMM")}`,
      );
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    }
  };

  const lockLabel = (d) => {
    if (d.lock_reason === "holiday" || d.is_holiday) return "Holiday";
    if (isWeekendIso(d.date) || d.lock_reason === "weekend") return "Weekend";
    if (d.lock_reason === "past") return "Past";
    return "Closed";
  };

  const statusLine = (d) => {
    if (d.is_holiday) {
      return (
        <span className="inline-flex items-center gap-1">
          <CalendarX2 size={12} /> Holiday
        </span>
      );
    }
    if (isWeekendIso(d.date) || d.lock_reason === "weekend") {
      return (
        <span className="inline-flex items-center gap-1">
          <CalendarX2 size={12} /> Weekend — closed
        </span>
      );
    }
    if (d.status === "in") {
      return (
        <span className="inline-flex items-center gap-1 text-success">
          <CheckCircle2 size={12} /> Coming in
        </span>
      );
    }
    if (d.status === "out") {
      return (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <XCircle size={12} /> Not coming
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <HelpCircle size={12} /> Not declared
      </span>
    );
  };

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
          const isOut = d.status === "out";
          const canMarkOut = d.can_mark_out !== false;
          const isWeekend = isWeekendIso(d.date) || d.lock_reason === "weekend";
          const canDeclare = Boolean(d.can_declare) && !isWeekend;
          return (
            <motion.div
              key={d.date}
              className={`flex items-center justify-between gap-3 py-4 ${!canDeclare ? "opacity-45" : ""}`}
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
                  <div className="text-xs text-muted-foreground">{statusLine(d)}</div>
                </div>
              </div>
              {canDeclare ? (
                <div className="flex gap-1.5 shrink-0" role="group" aria-label={`Attendance for ${d.date}`}>
                  <Button
                    size="sm"
                    variant={isIn ? "default" : "outline"}
                    className="min-h-11"
                    disabled={busyDate === d.date || isIn}
                    onClick={() => requestChoice(d, true)}
                    data-testid={`upcoming-${d.date}-coming-in`}
                    aria-pressed={isIn}
                  >
                    Coming in
                  </Button>
                  <Button
                    size="sm"
                    variant={isOut ? "default" : "outline"}
                    className="min-h-11"
                    disabled={busyDate === d.date || isOut || (isIn && !canMarkOut)}
                    onClick={() => requestChoice(d, false)}
                    data-testid={`upcoming-${d.date}-not-coming`}
                    aria-pressed={isOut}
                  >
                    Not coming
                  </Button>
                </div>
              ) : (
                <Badge variant="exception" className="gap-1"><Lock size={12} /> {lockLabel(d)}</Badge>
              )}
            </motion.div>
          );
        })}
      </div>

      <AlertDialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.declareIn ? "Mark as coming in?" : "Mark as not coming?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.day?.date
                ? `${format(parseISO(pending.day.date), "EEEE, d MMM")}. You can change this again before cutoff.`
                : "You can change this again before cutoff."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={toggleMut.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmChoice}
              disabled={toggleMut.isPending}
              data-testid="upcoming-attendance-confirm"
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
