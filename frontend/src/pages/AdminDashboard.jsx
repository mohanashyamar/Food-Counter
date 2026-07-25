import React, { useEffect, useState } from "react";
import client, { readCsrfToken } from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { Coffee, UtensilsCrossed, Cookie, Users, Building2, FileText, Sheet } from "lucide-react";
import { fetchBusinessToday } from "../lib/business-date";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";

const META = {
  breakfast: { icon: Coffee, tint: "meal-accent-breakfast", label: "Breakfast" },
  lunch: { icon: UtensilsCrossed, tint: "meal-accent-lunch", label: "Lunch" },
  snacks: { icon: Cookie, tint: "meal-accent-snacks", label: "Evening Snacks" },
};

export default function AdminDashboard() {
  const [date, setDate] = useState("");
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const load = async () => {
    if (!date) return;
    try {
      const { data } = await client.get(`/admin/counts/${date}`);
      setCounts(data);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    load();
    if (!date) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [date]);

  const download = async (meal, kind) => {
    const url = `${client.defaults.baseURL}/admin/report/${date}/${meal}/${kind}`;
    const res = await fetch(url, {
      credentials: "include",
      headers: { "X-CSRF-Token": readCsrfToken() },
    });
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `report_${date}_${meal}.${kind === "pdf" ? "pdf" : "xlsx"}`;
    a.click();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-10" data-testid="admin-dashboard-page">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div>
          <h1 className="text-3xl font-display font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Live counts • refreshes every 5s</p>
          <PasskeyEnrollBanner />
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-xs">Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" data-testid="admin-dashboard-date-picker" />
        </div>
      </div>

      {counts?.is_holiday && (
        <div className="mb-4 rounded-lg bg-muted border border-dashed p-3 text-sm">Holiday{counts.holiday_reason ? ` — ${counts.holiday_reason}` : ""}. Attendance is closed for this date.</div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card data-testid="admin-kpi-attendance-count" className="overflow-hidden border-primary/40 bg-primary/5">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><Building2 size={14} /> In office today</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-4xl font-display font-semibold tabular-nums text-primary">{counts?.attendance_count ?? "–"}</div>
            <div className="text-xs text-muted-foreground mt-1">Kitchen headcount • cutoff {counts?.attendance_cutoff ?? "—"}</div>
          </CardContent>
        </Card>
        <KpiCard label="Active employees" value={counts?.total_active_employees ?? "–"} icon={Users} testid="admin-kpi-total-count" />
        {(counts?.per_meal || []).slice(0, 2).map((m) => (
          <MealKpi key={m.meal} m={m} />
        ))}
      </div>

      {(counts?.per_meal || []).length > 2 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {(counts?.per_meal || []).slice(2).map((m) => (
            <MealKpi key={m.meal} m={m} />
          ))}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>Reports & Exports</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(counts?.per_meal || []).map((m) => (
            <div key={m.meal} className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3">
              <div className="flex items-center gap-3">
                <div className={`h-8 w-8 rounded-lg grid place-items-center ${META[m.meal].tint} text-primary-foreground`}>
                  {(() => { const I = META[m.meal].icon; return <I size={16} />; })()}
                </div>
                <div>
                  <div className="font-medium text-sm">{META[m.meal].label}</div>
                  <div className="text-xs text-muted-foreground">Collected {m.checked_in_count} · Walk-ins {m.walkin_count} · Pending {m.no_show_count}</div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => download(m.meal, "pdf")} data-testid={`export-${m.meal}-pdf`}><FileText size={14} className="mr-1" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => download(m.meal, "excel")} data-testid={`export-${m.meal}-excel`}><Sheet size={14} className="mr-1" /> Excel</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function MealKpi({ m }) {
  const meta = META[m.meal];
  return (
    <Card data-testid={`admin-kpi-${m.meal}-count`} className="overflow-hidden">
      <div className={`${meta.tint} h-1.5`} />
      <CardHeader className="pb-1"><CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><meta.icon size={14} /> {meta.label}</CardTitle></CardHeader>
      <CardContent>
        <div className="text-3xl font-display font-semibold tabular-nums">{m.checked_in_count}</div>
        <div className="text-xs text-muted-foreground mt-1">collected • {m.walkin_count} walk-ins • {m.no_show_count} pending</div>
      </CardContent>
    </Card>
  );
}

function KpiCard({ label, value, icon: Icon, testid }) {
  return (
    <Card data-testid={testid}>
      <CardHeader className="pb-1"><CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><Icon size={14} /> {label}</CardTitle></CardHeader>
      <CardContent><div className="text-3xl font-display font-semibold tabular-nums">{value}</div></CardContent>
    </Card>
  );
}
