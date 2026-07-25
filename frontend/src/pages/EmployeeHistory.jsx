import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { format, parseISO } from "date-fns";
import { CheckCircle2, Building2 } from "lucide-react";

const MEAL_LABEL = { breakfast: "Breakfast", lunch: "Lunch", snacks: "Evening Snacks" };

export default function EmployeeHistory() {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    client.get("/me/history").then((r) => setRows(r.data)).catch(() => {});
  }, []);

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 lg:py-10" data-testid="employee-history-page">
      <h1 className="text-2xl font-display font-semibold mb-4">History</h1>
      {rows.length === 0 && (
        <Card><CardContent className="py-10 text-center text-muted-foreground text-sm">No attendance yet</CardContent></Card>
      )}
      <div className="space-y-3">
        {rows.map((r) => {
          const isIn = r.status === "in";
          return (
            <Card key={r.id || r.date}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{format(parseISO(r.date), "EEE, d MMM yyyy")}</CardTitle>
                  {isIn ? (
                    <Badge className="gap-1 bg-[color:hsl(var(--success))] text-[color:hsl(var(--success-foreground))]"><Building2 size={12} /> In office</Badge>
                  ) : (
                    <Badge variant="outline">Not counted</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {r.collected_meals?.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {r.collected_meals.map((m) => (
                      <Badge key={m} className="gap-1 bg-[color:hsl(var(--info))] text-primary-foreground">
                        <CheckCircle2 size={12} /> {MEAL_LABEL[m] || m}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">No meals collected</div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
