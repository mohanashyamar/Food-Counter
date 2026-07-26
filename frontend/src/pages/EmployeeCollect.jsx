import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Button } from "../components/ui/button";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";
import { Coffee, UtensilsCrossed, Cookie, CheckCircle2, AlertTriangle, XCircle, UserPlus, Loader2, Camera } from "lucide-react";
import { resultAppear } from "../lib/motion";
import { Skeleton } from "../components/ui/skeleton";

const MEALS = [
  { key: "breakfast", label: "Breakfast", icon: Coffee, accent: "meal-accent-breakfast" },
  { key: "lunch", label: "Lunch", icon: UtensilsCrossed, accent: "meal-accent-lunch" },
  { key: "snacks", label: "Evening Snacks", icon: Cookie, accent: "meal-accent-snacks" },
];

export default function EmployeeCollect() {
  const preferReduced = useReducedMotion();
  const { user } = useAuth();
  const [busyMeal, setBusyMeal] = useState(null);
  const [result, setResult] = useState(null);
  const [dateLabel, setDateLabel] = useState("");

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => setDateLabel(format(parseIsoDateLocal(today), "EEE, d MMM")))
      .catch(() => setDateLabel(format(new Date(), "EEE, d MMM")));
  }, []);

  const collect = async (meal, walkIn = false) => {
    setBusyMeal(meal);
    try {
      const { data } = await client.post("/counter/self-collect", { meal, walk_in: walkIn });
      setResult({ ...data, meal });
      if (data.status === "ok") toast.success(data.message);
      else if (data.status === "duplicate") toast.error(data.message);
      else if (data.status === "walkin_blocked") {
        toast.error(data.message || "Walk-ins blocked — ask an admin to mark Coming in first.");
      }
      else if (data.status === "walkin_required") {
        toast("Not on today's headcount", { description: "Collect as walk-in for plates only, or ask an admin to mark Coming in." });
      }
      else toast.error(data.message);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Collection failed");
    } finally {
      setBusyMeal(null);
    }
  };

  const enter = preferReduced
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : {
        initial: { y: 8, opacity: 0 },
        animate: { y: 0, opacity: 1 },
        exit: { opacity: 0 },
        transition: resultAppear,
      };

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:py-10" data-testid="employee-collect-page">
      <div className="mb-8">
        <div className="text-label text-muted-foreground">Food counter</div>
        <h1 className="font-semibold">Collect your meal</h1>
        <p className="text-[15px] text-muted-foreground mt-1">
          {user?.name ? `Signed in as ${user.name}. ` : ""}Pick the meal you're collecting now —{" "}
          {dateLabel ? (
            dateLabel
          ) : (
            <Skeleton className="inline-block h-4 w-28 align-middle" aria-label="Loading date" />
          )}
          .
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3" data-testid="collect-open-scan">
          <Link to="/me/scan">
            <Camera size={14} className="mr-1" /> Scan counter QR
          </Link>
        </Button>
      </div>

      <div className="space-y-2">
        {MEALS.map((m) => {
          const Icon = m.icon;
          return (
            <div
              key={m.key}
              className="flex overflow-hidden border border-border bg-card"
              data-testid={`collect-meal-${m.key}`}
            >
              <div className={`${m.accent} w-1.5 shrink-0`} aria-hidden />
              <div className="flex-1 flex items-center justify-between gap-3 px-4 py-3 min-h-14">
                <div className="flex items-center gap-3 min-w-0">
                  <Icon size={20} className="text-primary shrink-0" aria-hidden />
                  <div className="font-medium truncate">{m.label}</div>
                </div>
                <Button
                  className="min-h-11 shrink-0"
                  onClick={() => collect(m.key)}
                  disabled={busyMeal === m.key}
                  data-testid={`collect-meal-${m.key}-button`}
                >
                  {busyMeal === m.key ? <Loader2 size={16} className="animate-spin" /> : "Collect"}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <AnimatePresence>
        {result && (
          <motion.div
            {...enter}
            className={`mt-6 signal-banner p-4 space-y-3 ${
              result.status === "ok"
                ? "signal-banner-success bg-success/10"
                : result.status === "walkin_blocked" || ["invalid", "inactive", "error", "duplicate"].includes(result.status)
                  ? "signal-banner-destructive bg-destructive/10"
                  : ""
            }`}
            aria-live="polite"
            role="status"
          >
            <div className="font-medium text-sm flex items-center gap-2">
              {result.status === "ok" && <CheckCircle2 className="text-success" size={18} />}
              {result.status === "duplicate" && <AlertTriangle className="text-destructive" size={18} />}
              {["invalid", "walkin_blocked", "inactive", "error"].includes(result.status) && <XCircle className="text-destructive" size={18} />}
              {result.status === "walkin_required" && <UserPlus className="text-primary" size={18} />}
              {result.message}
            </div>
            {result.status === "walkin_required" && (
              <>
                <p className="text-sm text-muted-foreground">
                  You’re not on today’s kitchen headcount. Walk-in collects plates only — it does not add you to the declared count.
                </p>
                <Button className="w-full min-h-14" onClick={() => collect(result.meal, true)} disabled={busyMeal === result.meal} data-testid="collect-walkin-button">
                  <UserPlus size={16} className="mr-2" /> Collect as walk-in
                </Button>
              </>
            )}
            {result.status === "walkin_blocked" && (
              <p className="text-sm text-muted-foreground">
                Ask an admin to mark you Coming in (late provision), then collect normally.
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
