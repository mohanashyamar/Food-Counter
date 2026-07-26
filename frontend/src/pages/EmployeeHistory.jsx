import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { format, parseISO } from "date-fns";
import { CheckCircle2, Building2 } from "lucide-react";
import { useMeHistory } from "../hooks/use-attendance";
import { enterMotion } from "../lib/motion";

const MEAL_LABEL = { breakfast: "Breakfast", lunch: "Lunch", snacks: "Evening Snacks" };

export default function EmployeeHistory() {
  const preferReduced = useReducedMotion();
  const { data: rows = [], isLoading: loading } = useMeHistory();

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 lg:py-10" data-testid="employee-history-page">
      <h1 className="font-semibold mb-4">History</h1>
      {loading && (
        <div className="space-y-0 divide-y border-y border-border" aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="py-4 space-y-2">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-2.5 w-1/2" />
            </div>
          ))}
        </div>
      )}
      {!loading && rows.length === 0 && (
        <div className="border-y border-border py-10 text-center text-muted-foreground text-sm">No attendance yet</div>
      )}
      <div className="space-y-0 divide-y border-y border-border">
        {rows.map((r) => {
          const isIn = r.status === "in";
          return (
            <motion.div
              key={r.id || r.date}
              className="py-4 space-y-2"
              initial={preferReduced ? false : enterMotion.initial}
              animate={enterMotion.animate}
              transition={preferReduced ? { duration: 0 } : enterMotion.transition}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="text-[15px] font-medium">{format(parseISO(r.date), "EEE, d MMM yyyy")}</div>
                {isIn ? (
                  <Badge variant="success" className="gap-1"><Building2 size={12} /> In office</Badge>
                ) : (
                  <Badge variant="outline">Not counted</Badge>
                )}
              </div>
              {r.collected_meals?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {r.collected_meals.map((m) => (
                    <Badge key={m} variant="outline" className="gap-1">
                      <CheckCircle2 size={12} className="text-success" /> {MEAL_LABEL[m] || m}
                    </Badge>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">No meals collected</div>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
