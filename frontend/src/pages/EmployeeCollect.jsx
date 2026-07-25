import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";
import { Coffee, UtensilsCrossed, Cookie, CheckCircle2, AlertTriangle, XCircle, UserPlus, Loader2, Camera } from "lucide-react";

const MEALS = [
  { key: "breakfast", label: "Breakfast", icon: Coffee, accent: "meal-accent-breakfast" },
  { key: "lunch", label: "Lunch", icon: UtensilsCrossed, accent: "meal-accent-lunch" },
  { key: "snacks", label: "Evening Snacks", icon: Cookie, accent: "meal-accent-snacks" },
];

export default function EmployeeCollect() {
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
      else if (data.status === "duplicate") toast.warning(data.message);
      else if (data.status === "walkin_blocked") toast.error(data.message);
      else if (data.status === "walkin_required") toast("Not marked in", { description: "Collect as a walk-in below." });
      else toast.error(data.message);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Collection failed");
    } finally {
      setBusyMeal(null);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:py-10" data-testid="employee-collect-page">
      <div className="mb-6">
        <div className="text-xs text-muted-foreground">Food counter</div>
        <h1 className="text-2xl font-display font-semibold">Collect your meal</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {user?.name ? `Signed in as ${user.name}. ` : ""}Pick the meal you're collecting now — {dateLabel || "…"}.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3" data-testid="collect-open-scan">
          <Link to="/me/scan">
            <Camera size={14} className="mr-1" /> Scan counter QR
          </Link>
        </Button>
      </div>

      <div className="space-y-3">
        {MEALS.map((m) => {
          const Icon = m.icon;
          return (
            <Card key={m.key} className="overflow-hidden" data-testid={`collect-meal-${m.key}`}>
              <div className="flex">
                <div className={`${m.accent} w-2`} />
                <div className="flex-1 flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-card border grid place-items-center">
                      <Icon size={18} />
                    </div>
                    <div className="font-medium">{m.label}</div>
                  </div>
                  <Button
                    onClick={() => collect(m.key)}
                    disabled={busyMeal === m.key}
                    data-testid={`collect-meal-${m.key}-button`}
                  >
                    {busyMeal === m.key ? <Loader2 size={16} className="animate-spin" /> : "Collect"}
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <AnimatePresence>
        {result && (
          <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} className="mt-5">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  {result.status === "ok" && <CheckCircle2 className="text-[color:hsl(var(--success))]" size={18} />}
                  {result.status === "duplicate" && <AlertTriangle className="text-[color:hsl(var(--warning))]" size={18} />}
                  {["invalid", "walkin_blocked", "inactive", "error"].includes(result.status) && <XCircle className="text-destructive" size={18} />}
                  {result.status === "walkin_required" && <UserPlus className="text-primary" size={18} />}
                  {result.message}
                </CardTitle>
              </CardHeader>
              {result.status === "walkin_required" && (
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-3">You didn't mark yourself in for today. You can still collect as a walk-in.</p>
                  <Button className="w-full" onClick={() => collect(result.meal, true)} disabled={busyMeal === result.meal} data-testid="collect-walkin-button">
                    <UserPlus size={16} className="mr-2" /> Collect as walk-in
                  </Button>
                </CardContent>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
