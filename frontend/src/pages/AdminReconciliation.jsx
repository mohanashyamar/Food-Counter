import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { fetchBusinessToday } from "../lib/business-date";
import { isIsoDate } from "../lib/iso-date";

export default function AdminReconciliation() {
  const [date, setDate] = useState("");
  const [data, setData] = useState(null);

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isIsoDate(date)) return;
    client.get(`/admin/reconciliation/${date}`).then((r) => setData(r.data));
  }, [date]);

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <div className="flex items-end justify-between mb-6">
        <h1 className="text-3xl font-display font-semibold">Reconciliation</h1>
        <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="recon-date" /></div>
      </div>
      <div className="space-y-3">
        {(data?.per_meal || []).map((m) => (
          <Card key={m.meal}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">{m.name}</CardTitle>
                <div className="flex gap-2 text-xs">
                  <Badge variant="outline">Declared in {m.declared_in}</Badge>
                  <Badge variant="outline">Collected {m.checked_in}</Badge>
                  <Badge variant="outline">Walk-ins {m.walk_ins}</Badge>
                  <Badge className="bg-destructive text-destructive-foreground">No-shows {m.no_show_count}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {m.no_shows?.length ? (
                <div className="text-sm space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">No-shows</div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {m.no_shows.map((r, i) => (
                      <li key={i} className="border rounded-lg px-3 py-1.5 flex justify-between">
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
