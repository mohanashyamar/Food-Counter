import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import client, { readCsrfToken } from "../lib/api";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import { Badge } from "../components/ui/badge";
import { Coffee, UtensilsCrossed, Cookie, Users, Building2, FileText, Sheet, CheckCircle2, XCircle } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { fetchBusinessToday } from "../lib/business-date";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";
import { usePolledQuery } from "../hooks/use-polled-query";
import { useAdminLateArrivalRequests, useDecideLateArrival } from "../hooks/use-attendance";

const META = {
  breakfast: { icon: Coffee, tint: "meal-accent-breakfast", label: "Breakfast" },
  lunch: { icon: UtensilsCrossed, tint: "meal-accent-lunch", label: "Lunch" },
  snacks: { icon: Cookie, tint: "meal-accent-snacks", label: "Evening Snacks" },
};

export default function AdminDashboard() {
  const [date, setDate] = useState("");
  const [asOf, setAsOf] = useState(() => format(new Date(), "HH:mm"));
  const decideLate = useDecideLateArrival();
  const {
    data: lateRequests = [],
    isLoading: lateLoading,
    isFetching: lateFetching,
  } = useAdminLateArrivalRequests(date, "pending", {
    refetchInterval: 8000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const { data: counts, isLoading, isFetching } = usePolledQuery({
    queryKey: ["admin-counts", date],
    queryFn: async () => {
      const { data } = await client.get(`/admin/counts/${date}`);
      setAsOf(format(new Date(), "HH:mm"));
      return data;
    },
    enabled: Boolean(date),
  });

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

  const handleDecide = async (id, decision) => {
    try {
      await decideLate.mutateAsync({ id, decision });
      toast.success(decision === "approve" ? "Marked Coming in" : "Request denied");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Decision failed");
    }
  };

  const heroCount = counts?.attendance_count ?? "–";
  const showSkeleton = isLoading && !counts;
  const decidingId = decideLate.isPending ? decideLate.variables?.id : null;

  return (
    <div className="admin-surface admin-dense max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-8" data-testid="admin-dashboard-page">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6 border-b border-border pb-4">
        <div>
          <h1 className="font-semibold">Ops</h1>
          <p className="text-sm text-muted-foreground">
            Live headcount · as of {asOf}{isFetching ? " · refreshing…" : ""}
          </p>
          <PasskeyEnrollBanner />
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-xs">Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-auto" data-testid="admin-dashboard-date-picker" />
        </div>
      </div>

      {counts?.is_holiday && (
        <div className="mb-4 signal-banner signal-banner-exception p-3 text-sm">
          Holiday{counts.holiday_reason ? ` — ${counts.holiday_reason}` : ""}. Attendance is closed for this date.
        </div>
      )}

      <section className="mb-8" data-testid="admin-late-arrival-panel">
        <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
          <div>
            <h2 className="font-semibold">Late arrivals</h2>
            <p className="text-sm text-muted-foreground">
              Pending Coming-in requests for kitchen headcount
              {lateFetching ? " · refreshing…" : ""}
            </p>
          </div>
          <Badge variant="outline">{lateRequests.length} pending</Badge>
        </div>
        {lateLoading && lateRequests.length === 0 ? (
          <Skeleton className="h-16 w-full" />
        ) : lateRequests.length === 0 ? (
          <p className="text-sm text-muted-foreground border border-border p-3">No pending late arrival requests for this date.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="w-full text-sm" data-testid="admin-late-arrival-table">
              <thead>
                <tr className="border-b border-border text-left text-label text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Employee</th>
                  <th className="py-2 pr-3 font-medium cq-optional">Reason</th>
                  <th className="py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {lateRequests.map((row) => (
                  <tr key={row.id} className="border-b border-border/70">
                    <td className="py-3 pr-3">
                      <div className="font-medium">{row.employee_name || "Employee"}</div>
                      <div className="text-xs font-mono text-muted-foreground">{row.employee_code}</div>
                    </td>
                    <td className="py-3 pr-3 text-muted-foreground cq-optional">
                      {row.reason || "—"}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={decidingId === row.id}
                          onClick={() => handleDecide(row.id, "approve")}
                          data-testid={`late-arrival-approve-${row.id}`}
                        >
                          <CheckCircle2 size={14} className="mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={decidingId === row.id}
                          onClick={() => handleDecide(row.id, "deny")}
                          data-testid={`late-arrival-deny-${row.id}`}
                        >
                          <XCircle size={14} className="mr-1" />
                          Deny
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showSkeleton ? (
        <div className="mb-6 flex flex-wrap items-end gap-8 border-b border-border pb-6" aria-busy="true">
          <Skeleton className="h-16 w-32" />
          <Skeleton className="h-12 w-24" />
          <Skeleton className="h-12 w-24" />
        </div>
      ) : (
        <div className="mb-6 flex flex-wrap items-end gap-8 border-b border-border pb-6">
          <Link to="/admin/reports" className="block group" data-testid="admin-kpi-attendance-count">
            <div className="text-label text-muted-foreground flex items-center gap-1.5">
              <Building2 size={12} /> In office today
            </div>
            <div className="text-display-metric text-primary leading-none mt-1 group-hover:underline">{heroCount}</div>
            <div className="text-xs text-muted-foreground mt-2">Kitchen headcount · cutoff {counts?.attendance_cutoff ?? "—"}</div>
          </Link>
          <div className="flex flex-wrap gap-8" data-testid="admin-kpi-total-count">
            <Link to="/admin/employees" className="block group">
              <div className="text-label text-muted-foreground flex items-center gap-1"><Users size={12} /> Active</div>
              <div className="font-display text-3xl font-semibold tabular-nums group-hover:underline">{counts?.total_active_employees ?? "–"}</div>
            </Link>
            {(counts?.per_meal || []).map((m) => {
              const meta = META[m.meal];
              const Icon = meta.icon;
              return (
                <Link key={m.meal} to="/admin/reports" className="block group" data-testid={`admin-kpi-${m.meal}-count`}>
                  <div className="text-label text-muted-foreground flex items-center gap-1"><Icon size={12} /> {meta.label}</div>
                  <div className="font-display text-3xl font-semibold tabular-nums group-hover:underline">{m.checked_in_count}</div>
                  <div className="text-xs text-muted-foreground">
                    <span className="text-exception font-medium">{m.walkin_count} walk-in</span>
                    {" · "}
                    {m.no_show_count} pending
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <section>
        <h2 className="font-semibold mb-1">Reports & exports</h2>
        <p className="text-sm text-muted-foreground mb-3">Download collected lists for kitchen and finance.</p>
        <div className="admin-table-wrap">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-label text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Meal</th>
                <th className="py-2 pr-3 font-medium tabular-nums">Collected</th>
                <th className="py-2 pr-3 font-medium tabular-nums">Walk-ins</th>
                <th className="py-2 pr-3 font-medium tabular-nums cq-optional">Pending</th>
                <th className="py-2 font-medium">Export</th>
              </tr>
            </thead>
            <tbody>
              {showSkeleton ? (
                <tr><td colSpan={5} className="py-6"><Skeleton className="h-8 w-full" /></td></tr>
              ) : (
                (counts?.per_meal || []).map((m) => {
                  const meta = META[m.meal];
                  const Icon = meta.icon;
                  return (
                    <tr key={m.meal} className="border-b border-border/70">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2 font-medium">
                          <span className={`inline-block size-2 rounded-sm ${meta.tint}`} aria-hidden />
                          <Icon size={14} className="text-primary" />
                          {meta.label}
                        </div>
                      </td>
                      <td className="py-3 pr-3 tabular-nums font-mono">{m.checked_in_count}</td>
                      <td className="py-3 pr-3 tabular-nums font-mono text-exception font-medium">{m.walkin_count}</td>
                      <td className="py-3 pr-3 tabular-nums font-mono cq-optional">{m.no_show_count}</td>
                      <td className="py-3">
                        <div className="flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => download(m.meal, "pdf")} data-testid={`export-${m.meal}-pdf`}>
                            <FileText size={14} className="mr-1" /> PDF
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => download(m.meal, "excel")} data-testid={`export-${m.meal}-excel`}>
                            <Sheet size={14} className="mr-1" /> Excel
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
