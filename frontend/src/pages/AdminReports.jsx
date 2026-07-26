import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import client, { readCsrfToken } from "../lib/api";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Skeleton } from "../components/ui/skeleton";
import { FileText, Sheet, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { fetchBusinessToday, isWeekendIso } from "../lib/business-date";
import { isIsoDate } from "../lib/iso-date";
import { useEmployees } from "../hooks/use-employees";

const MEALS = ["breakfast", "lunch", "snacks"];
const PAGE_SIZE = 50;

export default function AdminReports() {
  const [date, setDate] = useState("");
  const [meal, setMeal] = useState("lunch");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const { data: allEmps = [] } = useEmployees();

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const emps = useMemo(
    () => allEmps.filter((e) => e.role === "employee" && e.status === "active"),
    [allEmps],
  );

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-report", date, meal],
    queryFn: async () => {
      const { data: report } = await client.get(`/admin/report/${date}/${meal}/list`);
      return report;
    },
    enabled: isIsoDate(date),
  });

  const rows = useMemo(() => data?.rows || [], [data?.rows]);
  const stats = data?.stats || null;

  useEffect(() => { setPage(0); }, [date, meal]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const paged = useMemo(
    () => rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [rows, page],
  );

  const download = async (kind) => {
    if (!isIsoDate(date)) {
      toast.error("Pick a valid date");
      return;
    }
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

  const addWalkin = async (empId) => {
    if (!isIsoDate(date)) {
      toast.error("Pick a valid date");
      return;
    }
    try {
      const { data: result } = await client.post("/counter/walkin", { employee_id: empId, meal, date });
      if (result.status === "ok") toast.success("Walk-in added"); else toast.error(result.message);
      refetch();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed");
    }
  };

  const walkinsBlocked = date ? isWeekendIso(date) : false;

  const filtered = useMemo(() => {
    if (q.length < 2) return [];
    const s = q.toLowerCase();
    return emps
      .filter((e) => e.name.toLowerCase().includes(s) || (e.employee_code || "").toLowerCase().includes(s))
      .slice(0, 5);
  }, [emps, q]);

  return (
    <div className="admin-surface max-w-6xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="font-semibold mb-1">Reports</h1>
      <p className="text-sm text-muted-foreground mb-6">Meal headcount lists for kitchen and finance.</p>
      <div className="flex flex-wrap items-end gap-3 mb-4 border-b border-border pb-4">
        <div className="space-y-1.5">
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="report-date" />
        </div>
        <div className="space-y-1.5">
          <Label>Meal</Label>
          <div className="flex gap-1">
            {MEALS.map((m) => (
              <Button key={m} size="sm" variant={meal === m ? "default" : "outline"} onClick={() => setMeal(m)} className="capitalize" data-testid={`report-meal-${m}`}>
                {m}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 ml-auto">
          <Button variant="outline" size="sm" onClick={() => download("pdf")} data-testid="report-download-pdf"><FileText size={14} className="mr-1" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={() => download("excel")} data-testid="report-download-excel"><Sheet size={14} className="mr-1" /> Excel</Button>
        </div>
      </div>

      {stats && (
        <div className="flex flex-wrap gap-4 text-sm mb-4">
          <span>Declared in <b>{stats.declared_in}</b></span>
          <span>Collected <b>{stats.checked_in}</b></span>
          <span className="text-exception">Walk-ins <b>{stats.walk_ins}</b></span>
          {isFetching && <span className="text-muted-foreground">Refreshing…</span>}
        </div>
      )}

      <div className="mb-6 signal-banner p-4 space-y-3">
        <h2 className="text-sm font-semibold">Add walk-in manually</h2>
        {walkinsBlocked ? (
          <div className="text-sm text-destructive">Walk-ins are not allowed on Saturday or Sunday.</div>
        ) : (
          <>
            <Input placeholder="Search employee by name or code…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="report-walkin-search" />
            {q.length >= 2 && (
              <div className="space-y-1">
                {filtered.map((e) => (
                  <div key={e.id} className="flex items-center justify-between border rounded-md px-3 py-2 text-sm">
                    <span>{e.name} <span className="font-mono text-xs text-muted-foreground">{e.employee_code}</span></span>
                    <Button size="sm" onClick={() => addWalkin(e.id)} data-testid={`report-walkin-add-${e.employee_code}`}>
                      <UserPlus size={13} className="mr-1" /> Add walk-in
                    </Button>
                  </div>
                ))}
                {filtered.length === 0 && <div className="text-xs text-muted-foreground">No matches</div>}
              </div>
            )}
          </>
        )}
      </div>

      <div className="admin-table-wrap">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="py-2 px-3 font-medium">Name</th>
              <th className="py-2 px-3 font-medium">Code</th>
              <th className="py-2 px-3 font-medium cq-optional">Dept</th>
              <th className="py-2 px-3 font-medium">Walk-in</th>
              <th className="py-2 px-3 font-medium">Checked in</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={5} className="py-6 px-3"><Skeleton className="h-8 w-full" /></td></tr>
            )}
            {!isLoading && paged.map((r) => (
              <tr key={r.employee_id || r.employee_code} className="border-b border-border/70">
                <td className="py-2 px-3">{r.name}</td>
                <td className="py-2 px-3 font-mono text-xs">{r.employee_code}</td>
                <td className="py-2 px-3 cq-optional">{r.department}</td>
                <td className="py-2 px-3">{r.is_walk_in ? <Badge variant="exception">Yes</Badge> : "No"}</td>
                <td className="py-2 px-3">{r.checked_in ? <Badge variant="success">Yes</Badge> : <Badge variant="outline">No</Badge>}</td>
              </tr>
            ))}
            {!isLoading && rows.length === 0 && (
              <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No entries</td></tr>
            )}
          </tbody>
        </table>
        {rows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 py-3 text-sm">
            <span className="text-muted-foreground">
              {rows.length} rows · page {page + 1} of {pageCount}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
