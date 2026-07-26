import React, { useMemo, useState } from "react";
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
import { motion, useReducedMotion } from "framer-motion";
import {
  CheckCircle2,
  Lock,
  CalendarX2,
  Clock,
  BellRing,
  Building2,
  UtensilsCrossed,
  XCircle,
  HelpCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { Input } from "../components/ui/input";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { usePushNotifications } from "../hooks/use-push-notifications";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";
import {
  useAttendanceToday,
  useLateArrivalToday,
  useRequestLateArrival,
  useToggleAttendance,
} from "../hooks/use-attendance";
import { isWeekendIso } from "../lib/business-date";
import { resultAppear } from "../lib/motion";

export default function EmployeeToday() {
  const preferReduced = useReducedMotion();
  const push = usePushNotifications();
  const { data: day, isLoading: loading, refetch } = useAttendanceToday();
  const { data: lateReq } = useLateArrivalToday();
  const requestLate = useRequestLateArrival();
  const toggle = useToggleAttendance();
  const [pendingChoice, setPendingChoice] = useState(null);
  const [lateReason, setLateReason] = useState("");

  const enableReminders = async () => {
    try {
      await push.enable();
      toast.success("Cutoff reminders enabled");
    } catch (err) {
      toast.error(err?.message || "Couldn't enable reminders");
    }
  };

  const isIn = day?.status === "in";
  const isOut = day?.status === "out";
  const busy = toggle.isPending;
  const canMarkOut = day?.can_mark_out !== false;
  const isWeekend = Boolean(day?.date && isWeekendIso(day.date)) || day?.lock_reason === "weekend";
  const canDeclare = Boolean(day?.can_declare) && !isWeekend;
  const lockLabel =
    day?.is_holiday || day?.lock_reason === "holiday"
      ? "Holiday"
      : isWeekend
        ? "Weekend"
        : day?.lock_reason === "past"
          ? "Past"
          : "Cutoff passed";

  const requestChoice = (declareIn) => {
    if (!canDeclare) return;
    if (declareIn && isIn) return;
    if (!declareIn && isOut) return;
    if (!declareIn && !canMarkOut) {
      toast.error("You already collected a meal today — ask an admin to correct attendance.");
      return;
    }
    setPendingChoice(declareIn);
  };

  const confirmChoice = async () => {
    if (!day || pendingChoice === null) return;
    const declareIn = pendingChoice;
    setPendingChoice(null);
    try {
      await toggle.mutateAsync({ date: day.date, declareIn });
      toast.success(declareIn ? "Marked as coming in" : "Marked as not coming");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    }
  };

  const handleRequestLateArrival = async () => {
    try {
      await requestLate.mutateAsync({ reason: lateReason.trim() });
      setLateReason("");
      toast.success("Late arrival request sent to admins");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not send request");
    }
  };

  const canRequestLate =
    !loading
    && day
    && !canDeclare
    && !day.is_holiday
    && !isIn
    && lateReq?.status !== "pending"
    && lateReq?.status !== "approved";

  const niceDate = useMemo(() => {
    if (!day?.date) return "";
    try {
      return format(parseISO(day.date), "EEEE, d MMM");
    } catch {
      return day.date;
    }
  }, [day]);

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
        {isWeekend && !day?.is_holiday && (
          <div className="mt-3 signal-banner signal-banner-exception p-3 flex items-center gap-2" data-testid="today-weekend-banner">
            <CalendarX2 size={18} className="text-exception shrink-0" />
            <div className="text-sm">Weekend — Coming in / Not coming is closed. Request late arrival below if you need kitchen headcount.</div>
          </div>
        )}
        {push.supported && !push.enabled && !push.loading && (
          <div className="mt-3 signal-banner p-3 flex items-center justify-between gap-3" data-testid="push-reminder-banner">
            <div className="flex items-center gap-2 text-sm">
              <BellRing size={16} className="text-muted-foreground shrink-0" />
              Get a reminder before cutoff if you forget to declare.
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
            className="space-y-4"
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
                    <CheckCircle2 size={12} /> Coming in
                  </Badge>
                ) : isOut ? (
                  <Badge variant="secondary" className="gap-1" data-testid="attendance-status-badge">
                    <XCircle size={12} /> Not coming
                  </Badge>
                ) : !canDeclare ? (
                  <Badge variant="exception" className="gap-1" data-testid="attendance-status-badge">
                    <Lock size={12} /> {lockLabel}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="gap-1" data-testid="attendance-status-badge">
                    <HelpCircle size={12} /> Not declared
                  </Badge>
                )}
              </div>
            </div>
            <p className="text-[15px] text-muted-foreground max-w-prose">
              {isWeekend
                ? "Saturday and Sunday are closed for Coming in / Not coming."
                : isIn
                  ? "You're counted for meals today. Collect at the counter when ready."
                  : isOut && canDeclare
                    ? "You're not counted for meals today. You can change this before cutoff."
                    : canDeclare
                      ? "Choose Coming in to be counted for meals, or Not coming if you won't be here."
                      : day?.is_holiday
                        ? "Attendance is closed for this holiday."
                        : "Declaration is closed. For a weekday meal without being counted, use Collect as a walk-in. If kitchen needs you in the headcount, ask an admin to mark Coming in first."}
            </p>
            {isIn && day?.has_collection && (
              <p className="text-xs text-muted-foreground" data-testid="attendance-collected-hint">
                You already collected today — Not coming is locked. Ask an admin to correct if needed.
              </p>
            )}
            {canDeclare ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="Attendance for today">
                <Button
                  disabled={busy || isIn}
                  variant={isIn ? "default" : "outline"}
                  className="w-full min-h-14 text-base"
                  onClick={() => requestChoice(true)}
                  data-testid="attendance-coming-in-button"
                  aria-pressed={isIn}
                >
                  <CheckCircle2 size={16} className="mr-2" />
                  {busy && pendingChoice === null && !isIn ? "Working…" : "Coming in"}
                </Button>
                <Button
                  disabled={busy || isOut || (isIn && !canMarkOut)}
                  variant={isOut ? "default" : "outline"}
                  className="w-full min-h-14 text-base"
                  onClick={() => requestChoice(false)}
                  data-testid="attendance-not-coming-button"
                  aria-pressed={isOut}
                >
                  <XCircle size={16} className="mr-2" />
                  Not coming
                </Button>
              </div>
            ) : (
              <div className="opacity-40" aria-hidden>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button disabled variant="outline" className="w-full min-h-14 text-base">
                    <CheckCircle2 size={16} className="mr-2" /> Coming in
                  </Button>
                  <Button disabled variant="outline" className="w-full min-h-14 text-base">
                    <XCircle size={16} className="mr-2" /> Not coming
                  </Button>
                </div>
              </div>
            )}
            {!canDeclare && !day?.is_holiday && !isWeekend && (
              <p className="text-xs text-muted-foreground" data-testid="attendance-locked-hint">
                Locked after {day?.cutoff_time || "cutoff"}. Walk-in = plates only; request late arrival = kitchen headcount after admin approval.
              </p>
            )}
            {lateReq?.status === "pending" && (
              <div className="signal-banner signal-banner-exception p-3 text-sm" data-testid="late-arrival-pending">
                Late arrival request pending admin approval.
                {lateReq.reason ? ` Reason: ${lateReq.reason}` : ""}
              </div>
            )}
            {lateReq?.status === "approved" && (
              <div className="signal-banner signal-banner-success p-3 text-sm" data-testid="late-arrival-approved">
                Late arrival approved — you are Coming in for kitchen headcount.
              </div>
            )}
            {lateReq?.status === "denied" && (
              <div className="signal-banner signal-banner-destructive p-3 text-sm" data-testid="late-arrival-denied">
                Late arrival was denied{lateReq.admin_note ? `: ${lateReq.admin_note}` : "."}
                You can request again or use weekday walk-in for plates only.
              </div>
            )}
            {canRequestLate && (
              <div className="space-y-2 border-t border-border pt-4" data-testid="late-arrival-request-panel">
                <div className="text-sm font-medium">Need kitchen headcount?</div>
                <p className="text-xs text-muted-foreground">
                  Request late arrival so an admin can mark you Coming in. Weekday walk-in still works for plates without approval.
                </p>
                <Input
                  value={lateReason}
                  onChange={(e) => setLateReason(e.target.value)}
                  placeholder="Optional reason"
                  maxLength={280}
                  data-testid="late-arrival-reason"
                  aria-label="Late arrival reason"
                />
                <Button
                  className="w-full min-h-14"
                  variant="outline"
                  disabled={requestLate.isPending}
                  onClick={handleRequestLateArrival}
                  data-testid="late-arrival-request-button"
                >
                  {requestLate.isPending ? "Sending…" : "Request late arrival"}
                </Button>
              </div>
            )}
            {(isIn || (!canDeclare && !day?.is_holiday && !isWeekend)) && (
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

      <AlertDialog open={pendingChoice !== null} onOpenChange={(open) => { if (!open) setPendingChoice(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingChoice ? "Mark as coming in?" : "Mark as not coming?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingChoice
                ? "You'll be counted for meals today. You can change this before cutoff."
                : "You won't be counted for meals today. You can change this before cutoff."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmChoice} disabled={busy} data-testid="attendance-confirm-action">
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
