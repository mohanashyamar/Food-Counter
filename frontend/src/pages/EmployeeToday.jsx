import React, { useMemo } from "react";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, Lock, CalendarX2, Clock, BellRing, Building2, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { usePushNotifications } from "../hooks/use-push-notifications";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";
import { useAttendanceToday, useToggleAttendance } from "../hooks/use-attendance";
import { resultAppear } from "../lib/motion";

export default function EmployeeToday() {
  const preferReduced = useReducedMotion();
  const push = usePushNotifications();
  const { data: day, isLoading: loading, refetch } = useAttendanceToday();
  const toggle = useToggleAttendance();

  const enableReminders = async () => {
    try {
      await push.enable();
      toast.success("Cutoff reminders enabled");
    } catch (err) {
      toast.error(err?.message || "Couldn't enable reminders");
    }
  };

  const isIn = day?.status === "in";
  const busy = toggle.isPending;

  const setDeclaration = async (declareIn) => {
    if (!day) return;
    try {
      await toggle.mutateAsync({ date: day.date, currentlyIn: !declareIn });
      toast.success(declareIn ? "Marked in office for today" : "Marked not in office");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    }
  };

  const niceDate = useMemo(() => {
    if (!day?.date) return "";
    try {
      return format(parseISO(day.date), "EEEE, d MMM");
    } catch {
      return day.date;
    }
  }, [day]);

  const lockLabel =
    day?.lock_reason === "holiday" ? "Holiday" : day?.lock_reason === "past" ? "Past" : "Cutoff passed";

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:max-w-2xl lg:py-10" data-testid="employee-today-page">
      <div className="mb-8">
        <div className="text-label text-muted-foreground">Today</div>
        <h1 className="font-semibold">{niceDate || "—"}</h1>
        {day?.is_holiday && (
          <div className="mt-3 signal-banner signal-banner-exception p-3 flex items-center gap-2" data-testid="today-holiday-banner">
            <CalendarX2 size={18} className="text-exception shrink-0" />
            <div className="text-sm">Holiday{day.holiday_reason ? ` — ${day.holiday_reason}` : ""}. Attendance is closed.</div>
          </div>
        )}
        {push.supported && !push.enabled && !push.loading && (
          <div className="mt-3 signal-banner p-3 flex items-center justify-between gap-3" data-testid="push-reminder-banner">
            <div className="flex items-center gap-2 text-sm">
              <BellRing size={16} className="text-muted-foreground shrink-0" />
              Get a reminder before cutoff if you forget to mark in.
            </div>
            <Button size="sm" variant="outline" onClick={enableReminders} data-testid="push-reminder-enable-button">
              Enable
            </Button>
          </div>
        )}
        <PasskeyEnrollBanner />
      </div>

      {loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading today">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <div className="space-y-6">
          <motion.section
            initial={preferReduced ? false : { y: 8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={preferReduced ? { duration: 0 } : resultAppear}
            data-testid="attendance-card"
            className={`space-y-4 ${!day?.can_declare ? "opacity-90" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Building2 size={22} className="text-primary shrink-0" aria-hidden />
                <div>
                  <h2 className="font-semibold">In office today?</h2>
                  <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                    <Clock size={12} /> Declare before {day?.cutoff_time}
                  </div>
                </div>
              </div>
              <div>
                {isIn ? (
                  <Badge variant="success" className="gap-1" data-testid="attendance-status-badge">
                    <CheckCircle2 size={12} /> In office
                  </Badge>
                ) : !day?.can_declare ? (
                  <Badge variant="exception" className="gap-1" data-testid="attendance-status-badge">
                    <Lock size={12} /> {lockLabel}
                  </Badge>
                ) : (
                  <Badge variant="secondary" data-testid="attendance-status-badge">Not counted</Badge>
                )}
              </div>
            </div>
            <p className="text-[15px] text-muted-foreground max-w-prose">
              {isIn
                ? "You're counted for meals today. Collect at the counter when ready."
                : "You won't be counted for meals until you mark yourself in."}
            </p>
            <Button
              disabled={!day?.can_declare || busy}
              variant={isIn ? "outline" : "default"}
              className="w-full min-h-14 text-base"
              onClick={() => setDeclaration(!isIn)}
              data-testid="attendance-toggle-button"
            >
              {busy ? "Working..." : isIn ? "Mark as not in office" : day?.can_declare ? "I'm in office today" : lockLabel}
            </Button>
            {isIn && (
              <Button asChild variant="outline" className="w-full min-h-14" data-testid="attendance-collect-link">
                <Link to="/collect">
                  <UtensilsCrossed size={16} className="mr-2" /> Collect food
                </Link>
              </Button>
            )}
          </motion.section>

          <div className="border-t border-border pt-4">
            <BulkRegisterDialog onDone={() => refetch()} />
          </div>
        </div>
      )}
    </div>
  );
}
