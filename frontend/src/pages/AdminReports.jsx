import React, { useEffect, useState } from "react";
import client, { readCsrfToken } from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { FileText, Sheet, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { fetchBusinessToday, isWeekendIso } from "../lib/business-date";
import { isIsoDate } from "../lib/iso-date";

const MEALS = ["breakfast", "lunch", "snacks"];

export default function AdminReports() {
  const [date, setDate] = useState("");
  const [meal, setMeal] = useState("lunch");
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [emps, setEmps] = useState([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const load = async () => {
    if (!isIsoDate(date)) return;
    const { data } = await client.get(`/admin/report/${date}/${meal}/list`);
    setRows(data.rows); setStats(data.stats);
  };

  useEffect(() => { load(); }, [date, meal]);
  useEffect(() => { client.get("/admin/employees").then((r) => setEmps(r.data.filter((e) => e.role === "employee" && e.status === "active"))); }, []);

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
      const { data } = await client.post("/counter/walkin", { employee_id: empId, meal, date });
      if (data.status === "ok") toast.success("Walk-in added"); else toast.error(data.message);
      load();
    } catch (err) { toast.error(err?.response?.data?.detail || "Failed"); }
  };

  const walkinsBlocked = date ? isWeekendIso(date) : false;

  const filtered = emps.filter((e) => {
    if (!q) return true;
    const s = q.toLowerCase();
    return e.name.toLowerCase().includes(s) || (e.employee_code || "").toLowerCase().includes(s);
  }).slice(0, 5);

  return (
    <div className="max-w-6xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="text-3xl font-display font-semibold mb-6">Reports</h1>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="report-date" /></div>
        <div className="space-y-1.5"><Label>Meal</Label>
          <div className="flex gap-1">
            {MEALS.map((m) => (
              <Button key={m} size="sm" variant={meal === m ? "default" : "outline"} onClick={() => setMeal(m)} data-testid={`report-meal-${m}`}>{m}</Button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 ml-auto">
          <Button variant="outline" onClick={() => download("pdf")} data-testid="report-download-pdf"><FileText size={14} className="mr-1" /> PDF</Button>
          <Button variant="outline" onClick={() => download("excel")} data-testid="report-download-excel"><Sheet size={14} className="mr-1" /> Excel</Button>
        </div>
      </div>

      {stats && (
        <div className="flex flex-wrap gap-3 mb-4 text-sm">
          <Badge variant="outline">Declared in: <b className="ml-1">{stats.declared_in}</b></Badge>
          <Badge variant="outline">Collected: <b className="ml-1">{stats.checked_in}</b></Badge>
          <Badge variant="outline">Walk-ins: <b className="ml-1">{stats.walk_ins}</b></Badge>
        </div>
      )}

      <Card className="mb-4">
        <CardHeader><CardTitle className="text-base">Add walk-in manually</CardTitle></CardHeader>
        <CardContent>
          {walkinsBlocked ? <div className="text-sm text-destructive">Walk-ins are not allowed on Saturday or Sunday.</div> : (
            <div className="space-y-2">
              <Input placeholder="Search employee by name or code..." value={q} onChange={(e) => setQ(e.target.value)} data-testid="report-walkin-search" />
              {q.length >= 2 && (
                <div className="space-y-1">
                  {filtered.map((e) => (
                    <div key={e.id} className="flex items-center justify-between border rounded-lg px-3 py-2 text-sm">
                      <div><span className="font-medium">{e.name}</span> <span className="font-mono text-xs text-muted-foreground">{e.employee_code}</span></div>
                      <Button size="sm" onClick={() => addWalkin(e.id)} data-testid={`report-walkin-add-${e.employee_code}`}><UserPlus size={13} className="mr-1" /> Add walk-in</Button>
                    </div>
                  ))}
                  {filtered.length === 0 && <div className="text-xs text-muted-foreground">No matches</div>}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/60"><tr className="text-left"><th className="py-2 px-3">#</th><th className="py-2 px-3">Name</th><th className="py-2 px-3">Code</th><th className="py-2 px-3">Dept</th><th className="py-2 px-3">Walk-in</th><th className="py-2 px-3">Checked-in</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="py-2 px-3">{i + 1}</td>
                  <td className="py-2 px-3">{r.name}</td>
                  <td className="py-2 px-3 font-mono text-xs">{r.employee_code}</td>
                  <td className="py-2 px-3">{r.department}</td>
                  <td className="py-2 px-3">{r.is_walk_in ? <Badge className="bg-[color:hsl(var(--warning))] text-[color:hsl(var(--warning-foreground))]">Yes</Badge> : "No"}</td>
                  <td className="py-2 px-3">{r.checked_in ? <Badge className="bg-[color:hsl(var(--success))] text-[color:hsl(var(--success-foreground))]">Yes</Badge> : <Badge variant="outline">No</Badge>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">No entries</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
