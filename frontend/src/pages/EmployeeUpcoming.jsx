import React, { useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import client from "../lib/api";
import { Card, CardContent } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { CheckCircle2, Lock, CalendarX2, Building2 } from "lucide-react";
import { toast } from "sonner";
import BulkRegisterDialog from "../components/BulkRegisterDialog";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";

export default function EmployeeUpcoming() {
  const [days, setDays] = useState([]);
  const [busyDate, setBusyDate] = useState(null);
  const [dateRange, setDateRange] = useState([]);

  const load = async (range) => {
    const results = await Promise.all(range.map((d) => client.get(`/attendance/${d}`).then((r) => r.data)));
    setDays(results);
  };

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => {
        const base = parseIsoDateLocal(today);
        const range = Array.from({ length: 7 }, (_, i) => format(addDays(base, i), "yyyy-MM-dd"));
        setDateRange(range);
        return load(range);
      })
      .catch(() => {});
  }, []);

  const toggle = async (d) => {
    setBusyDate(d.date);
    try {
      if (d.status === "in") await client.delete(`/attendance/${d.date}`);
      else await client.post(`/attendance/${d.date}`);
      toast.success(`${d.status === "in" ? "Marked not in" : "Marked in"} for ${format(parseISO(d.date), "EEE, d MMM")}`);
      await load(dateRange);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    } finally {
      setBusyDate(null);
    }
  };

  const lockLabel = (d) => (d.lock_reason === "holiday" ? "Holiday" : d.lock_reason === "past" ? "Past" : "Closed");

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 lg:py-10" data-testid="employee-upcoming-page">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-display font-semibold">Upcoming</h1>
        <div className="w-full sm:w-auto"><BulkRegisterDialog onDone={() => load(dateRange)} /></div>
      </div>
      <div className="space-y-3">
        {days.map((d) => {
          const isIn = d.status === "in";
          return (
            <Card key={d.date}>
              <CardContent className="flex items-center justify-between gap-3 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-lg bg-card border grid place-items-center shrink-0">
                    <Building2 size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{format(parseISO(d.date), "EEE, d MMM")}</div>
                    <div className="text-xs text-muted-foreground">
                      {d.is_holiday ? (
                        <span className="inline-flex items-center gap-1"><CalendarX2 size={12} /> Holiday</span>
                      ) : isIn ? (
                        <span className="inline-flex items-center gap-1 text-[color:hsl(var(--success))]"><CheckCircle2 size={12} /> In office</span>
                      ) : (
                        "Not counted"
                      )}
                    </div>
                  </div>
                </div>
                {d.can_declare ? (
                  <Button
                    size="sm"
                    variant={isIn ? "outline" : "default"}
                    disabled={busyDate === d.date}
                    onClick={() => toggle(d)}
                    data-testid={`upcoming-${d.date}-toggle`}
                  >
                    {busyDate === d.date ? "..." : isIn ? "Mark out" : "Mark in"}
                  </Button>
                ) : (
                  <Badge variant="outline" className="gap-1"><Lock size={12} /> {lockLabel(d)}</Badge>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
