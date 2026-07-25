import React, { useEffect, useMemo, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { motion } from "framer-motion";
import { CheckCircle2, Lock, CalendarX2, Clock, Loader2, BellRing, Building2, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { usePushNotifications } from "../hooks/use-push-notifications";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";

export default function EmployeeToday() {
  const [day, setDay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const push = usePushNotifications();

  const enableReminders = async () => {
    try {
      await push.enable();
      toast.success("Cutoff reminders enabled");
    } catch (err) {
      toast.error(err?.message || "Couldn't enable reminders");
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await client.get("/attendance/today");
      setDay(data);
    } catch (err) {
      toast.error("Failed to load today's status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const isIn = day?.status === "in";

  const setDeclaration = async (declareIn) => {
    if (!day) return;
    setBusy(true);
    try {
      if (declareIn) {
        await client.post(`/attendance/${day.date}`);
        toast.success("Marked in office for today");
      } else {
        await client.delete(`/attendance/${day.date}`);
        toast.success("Marked not in office");
      }
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const niceDate = useMemo(() => {
    if (!day) return "";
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
      <div className="mb-6">
        <div className="text-xs text-muted-foreground">Today</div>
        <h1 className="text-2xl font-display font-semibold">{niceDate}</h1>
        {day?.is_holiday && (
          <div className="mt-3 rounded-lg bg-muted border border-dashed p-3 flex items-center gap-2" data-testid="today-holiday-banner">
            <CalendarX2 size={18} className="text-muted-foreground" />
            <div className="text-sm">Holiday{day.holiday_reason ? ` — ${day.holiday_reason}` : ""}. Attendance is closed.</div>
          </div>
        )}
        {push.supported && !push.enabled && !push.loading && (
          <div className="mt-3 rounded-lg bg-muted/60 border p-3 flex items-center justify-between gap-3" data-testid="push-reminder-banner">
            <div className="flex items-center gap-2 text-sm">
              <BellRing size={16} className="text-muted-foreground" />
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
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="animate-spin mr-2" size={16} /> Loading...
        </div>
      ) : (
        <div className="space-y-4">
          <motion.div layout initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.22 }}>
            <Card data-testid="attendance-card" className={`overflow-hidden ${isIn ? "bg-accent/40" : ""} ${!day?.can_declare ? "opacity-90" : ""}`}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-xl bg-card border grid place-items-center">
                      <Building2 size={20} />
                    </div>
                    <div>
                      <CardTitle className="text-base">In office today?</CardTitle>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <Clock size={12} /> Declare before {day?.cutoff_time}
                      </div>
                    </div>
                  </div>
                  <div>
                    {isIn ? (
                      <Badge className="bg-[color:hsl(var(--success))] text-[color:hsl(var(--success-foreground))] gap-1" data-testid="attendance-status-badge">
                        <CheckCircle2 size={12} /> In office
                      </Badge>
                    ) : !day?.can_declare ? (
                      <Badge variant="outline" className="gap-1" data-testid="attendance-status-badge">
                        <Lock size={12} /> {lockLabel}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" data-testid="attendance-status-badge">Not counted</Badge>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-1 space-y-3">
                <p className="text-sm text-muted-foreground">
                  {isIn
                    ? "You're counted for meals today. You can collect your food at the counter."
                    : "You won't be counted for meals until you mark yourself in."}
                </p>
                <Button
                  disabled={!day?.can_declare || busy}
                  variant={isIn ? "outline" : "default"}
                  className="w-full h-12 text-base"
                  onClick={() => setDeclaration(!isIn)}
                  data-testid="attendance-toggle-button"
                >
                  {busy ? "Working..." : isIn ? "Mark as not in office" : day?.can_declare ? "I'm in office today" : lockLabel}
                </Button>
                {isIn && (
                  <Button asChild variant="secondary" className="w-full h-11" data-testid="attendance-collect-link">
                    <Link to="/collect">
                      <UtensilsCrossed size={16} className="mr-2" /> Collect food
                    </Link>
                  </Button>
                )}
              </CardContent>
            </Card>
          </motion.div>

          <div className="pt-2">
            <BulkRegisterDialog onDone={load} />
          </div>
        </div>
      )}
    </div>
  );
}
