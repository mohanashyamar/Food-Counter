import React, { useEffect, useRef, useState } from "react";
import client from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "../components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Label } from "../components/ui/label";
import { UserPlus, Upload, RotateCcw, UserX, Search, Copy, CheckCircle2, Download } from "lucide-react";
import { toast } from "sonner";

export default function AdminEmployees() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: "", employee_code: "", email: "", department: "", phone: "" });
  const fileRef = useRef();
  const [lastCreds, setLastCreds] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  const load = async () => { const { data } = await client.get("/admin/employees"); setRows(data); };
  useEffect(() => { load(); }, []);

  const filtered = rows.filter((r) => {
    if (!q) return true;
    const s = q.toLowerCase();
    return r.name.toLowerCase().includes(s) || (r.employee_code || "").toLowerCase().includes(s) || r.email.toLowerCase().includes(s) || (r.department || "").toLowerCase().includes(s);
  });

  const addOne = async (e) => {
    e.preventDefault();
    try {
      const { data } = await client.post("/admin/employees", addForm);
      toast.success(`Added ${addForm.name}`);
      setLastCreds([{ email: addForm.email, name: addForm.name, temp_password: data.temp_password }]);
      setAddForm({ name: "", employee_code: "", email: "", department: "", phone: "" });
      setAddOpen(false);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to add");
    }
  };

  const activate = async (r) => {
    await client.patch(`/admin/employees/${r.id}`, { status: "active" });
    toast.success("Activated");
    load();
  };

  const runConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, row } = confirmAction;
    setConfirmAction(null);
    if (type === "deactivate") {
      await client.patch(`/admin/employees/${row.id}`, { status: "inactive" });
      toast.success("Deactivated");
      load();
      return;
    }
    if (type === "regen") {
      const { data } = await client.post(`/admin/employees/${row.id}/regenerate-password`);
      setLastCreds([{ email: row.email, name: row.name, temp_password: data.temp_password }]);
      toast.success("Temp password sent");
    }
  };

  const upload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      const { data } = await client.post("/admin/employees/bulk-upload", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(`Created ${data.created_count} employees (${data.errors?.length || 0} errors)`);
      setLastCreds(data.credentials || []);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Bulk upload failed");
    } finally { e.target.value = ""; }
  };

  const copy = (text) => { navigator.clipboard.writeText(text); toast.success("Copied"); };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <div className="flex flex-wrap justify-between gap-3 mb-6">
        <h1 className="text-3xl font-display font-semibold">Employees</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search name, code, email..." value={q} onChange={(e) => setQ(e.target.value)} className="pl-8 w-64" data-testid="admin-employees-search-input" />
          </div>
          <a href="/employee-bulk-upload-template.xlsx" download data-testid="admin-employees-template-download">
            <Button type="button" variant="outline"><Download size={14} className="mr-1" /> Sample Excel</Button>
          </a>
          <input ref={fileRef} type="file" accept=".csv,.xlsx,.xlsm" hidden onChange={upload} data-testid="admin-employees-csv-file" />
          <Button variant="outline" onClick={() => fileRef.current?.click()} data-testid="admin-employees-csv-upload-button"><Upload size={14} className="mr-1" /> Bulk upload</Button>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild><Button data-testid="admin-add-employee-button"><UserPlus size={14} className="mr-1" /> Add</Button></DialogTrigger>
            <DialogContent><DialogHeader><DialogTitle>Add employee</DialogTitle></DialogHeader>
              <form onSubmit={addOne} className="space-y-3" data-testid="admin-add-employee-form">
                <div className="space-y-1.5"><Label>Name</Label><Input required value={addForm.name} onChange={(e) => setAddForm((s) => ({ ...s, name: e.target.value }))} data-testid="add-emp-name" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Employee code</Label><Input required value={addForm.employee_code} onChange={(e) => setAddForm((s) => ({ ...s, employee_code: e.target.value }))} data-testid="add-emp-code" /></div>
                  <div className="space-y-1.5"><Label>Department</Label><Input required value={addForm.department} onChange={(e) => setAddForm((s) => ({ ...s, department: e.target.value }))} data-testid="add-emp-dept" /></div>
                </div>
                <div className="space-y-1.5"><Label>Email</Label><Input type="email" required value={addForm.email} onChange={(e) => setAddForm((s) => ({ ...s, email: e.target.value }))} data-testid="add-emp-email" /></div>
                <div className="space-y-1.5"><Label>Phone (optional)</Label><Input value={addForm.phone} onChange={(e) => setAddForm((s) => ({ ...s, phone: e.target.value }))} /></div>
                <DialogFooter><Button type="submit" data-testid="add-emp-submit">Create</Button></DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="text-xs text-muted-foreground mb-3">
        Upload <span className="font-mono">.xlsx</span> or <span className="font-mono">.csv</span> with columns: <span className="font-mono">name, employee_code, email, department</span> (phone optional). Emails will receive temp passwords.
      </div>

      {lastCreds && lastCreds.length > 0 && (
        <Card className="mb-4 border-[color:hsl(var(--warning)/0.35)] bg-[color:hsl(var(--warning)/0.08)]">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Temp passwords (share in case emails are not delivered)</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            {lastCreds.map((c) => (
              <div key={c.email} className="flex items-center justify-between text-xs">
                <div>{c.name} — <span className="font-mono">{c.email}</span></div>
                <div className="flex items-center gap-2">
                  <span className="font-mono bg-card/70 px-2 py-0.5 rounded border">{c.temp_password}</span>
                  <Button size="sm" variant="ghost" onClick={() => copy(c.temp_password)} aria-label={`Copy password for ${c.email}`}><Copy size={12} /></Button>
                </div>
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setLastCreds(null)}>Dismiss</Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm" data-testid="admin-employees-table">
            <thead className="bg-muted/60">
              <tr className="text-left">
                <th className="py-2 px-3">Name</th>
                <th className="py-2 px-3">Code</th>
                <th className="py-2 px-3 hidden md:table-cell">Email</th>
                <th className="py-2 px-3 hidden md:table-cell">Dept</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-2 px-3">{r.name}</td>
                  <td className="py-2 px-3 font-mono text-xs">{r.employee_code}</td>
                  <td className="py-2 px-3 hidden md:table-cell">{r.email}</td>
                  <td className="py-2 px-3 hidden md:table-cell">{r.department}</td>
                  <td className="py-2 px-3"><Badge variant="outline">{r.role}</Badge></td>
                  <td className="py-2 px-3"><Badge variant={r.status === "active" ? "default" : "outline"}>{r.status}</Badge></td>
                  <td className="py-2 px-3">
                    <div className="flex gap-1">
                      {r.role === "employee" && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmAction({ type: "regen", row: r })} title="Regenerate password" aria-label={`Regenerate password for ${r.name}`}><RotateCcw size={13} /></Button>
                          {r.status === "active" ? (
                            <Button size="sm" variant="ghost" onClick={() => setConfirmAction({ type: "deactivate", row: r })} title="Deactivate" aria-label={`Deactivate ${r.name}`}><UserX size={13} /></Button>
                          ) : (
                            <Button size="sm" variant="ghost" onClick={() => activate(r)} title="Reactivate" aria-label={`Reactivate ${r.name}`}><CheckCircle2 size={13} /></Button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No employees found</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <AlertDialog open={Boolean(confirmAction)} onOpenChange={(open) => { if (!open) setConfirmAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.type === "deactivate" ? "Deactivate employee?" : "Regenerate password?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === "deactivate"
                ? `Deactivate ${confirmAction?.row?.name}? Past records are preserved.`
                : `Regenerate temp password for ${confirmAction?.row?.name}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runConfirmAction}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
