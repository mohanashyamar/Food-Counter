import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import client from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { fetchBusinessToday } from "../lib/business-date";
import { isIsoDate } from "../lib/iso-date";

export default function AdminReconciliation() {
  const [date, setDate] = useState("");

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["admin-reconciliation", date],
    queryFn: async () => {
      const { data: recon } = await client.get(`/admin/reconciliation/${date}`);
      return recon;
    },
    enabled: isIsoDate(date),
  });

  const meals = data?.per_meal || [];

  return (
    <div className="admin-surface max-w-5xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <div className="flex items-end justify-between mb-6">
        <h1 className="font-semibold">Reconciliation</h1>
        <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="recon-date" /></div>
      </div>
      {isLoading && (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {!isLoading && meals.length === 0 && (
        <div className="border-y border-border py-10 text-center text-sm text-muted-foreground">
          No reconciliation data for this date.
        </div>
      )}
      <div className="space-y-3">
        {meals.map((m) => (
          <Card key={m.meal}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">{m.name}</CardTitle>
                <div className="flex gap-2 text-xs">
                  <Badge variant="outline">Declared in {m.declared_in}</Badge>
                  <Badge variant="outline">Collected {m.checked_in}</Badge>
                  <Badge variant="exception">Walk-ins {m.walk_ins}</Badge>
                  <Badge variant="destructive">No-shows {m.no_show_count}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {m.no_shows?.length ? (
                <div className="text-sm space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">No-shows</div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {m.no_shows.map((r, i) => (
                      <li key={i} className="border rounded-md px-3 py-1.5 flex justify-between">
                        <span>{r.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">{r.employee_code}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : <div className="text-xs text-muted-foreground">Everyone declared in has collected this meal.</div>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
