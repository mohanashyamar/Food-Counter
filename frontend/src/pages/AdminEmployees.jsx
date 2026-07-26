import React, { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import client from "../lib/api";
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { Skeleton } from "../components/ui/skeleton";
import { UserPlus, Upload, RotateCcw, UserX, Search, Copy, CheckCircle2, Download, Pencil, Trash2, ShieldOff, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { employeeCreateSchema, employeeEditSchema, USER_ROLES } from "../lib/schemas/auth";
import { useEmployees, useInvalidateEmployees } from "../hooks/use-employees";
import { fetchBusinessToday } from "../lib/business-date";
import { format } from "date-fns";

const PAGE_SIZE = 50;

const ROLE_LABELS = {
  employee: "Employee",
  counter: "Counter",
  admin: "Admin",
};

const emptyAddForm = {
  name: "",
  employee_code: "",
  email: "",
  department: "",
  phone: "",
  role: "employee",
};

const emptyEditForm = {
  ...emptyAddForm,
  new_password: "",
};

const UserFormFields = ({ form, idPrefix }) => (
  <>
    <FormField control={form.control} name="name" render={({ field }) => (
      <FormItem>
        <FormLabel>Name</FormLabel>
        <FormControl><Input {...field} data-testid={`${idPrefix}-name`} maxLength={120} /></FormControl>
        <FormMessage />
      </FormItem>
    )} />
    <div className="grid grid-cols-2 gap-3">
      <FormField control={form.control} name="employee_code" render={({ field }) => (
        <FormItem>
          <FormLabel>Employee code</FormLabel>
          <FormControl><Input {...field} data-testid={`${idPrefix}-code`} maxLength={32} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
      <FormField control={form.control} name="department" render={({ field }) => (
        <FormItem>
          <FormLabel>Department</FormLabel>
          <FormControl><Input {...field} data-testid={`${idPrefix}-dept`} maxLength={120} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </div>
    <FormField control={form.control} name="email" render={({ field }) => (
      <FormItem>
        <FormLabel>Email</FormLabel>
        <FormControl><Input {...field} type="email" data-testid={`${idPrefix}-email`} /></FormControl>
        <FormMessage />
      </FormItem>
    )} />
    <FormField control={form.control} name="role" render={({ field }) => (
      <FormItem>
        <FormLabel>Role</FormLabel>
        <FormControl>
          <select
            {...field}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            data-testid={`${idPrefix}-role`}
            aria-label="User role"
          >
            {USER_ROLES.map((role) => (
              <option key={role} value={role}>{ROLE_LABELS[role]}</option>
            ))}
          </select>
        </FormControl>
        <FormMessage />
      </FormItem>
    )} />
    <FormField control={form.control} name="phone" render={({ field }) => (
      <FormItem>
        <FormLabel>Phone (optional)</FormLabel>
        <FormControl><Input {...field} maxLength={32} data-testid={`${idPrefix}-phone`} /></FormControl>
        <FormMessage />
      </FormItem>
    )} />
  </>
);

export default function AdminEmployees() {
  const { data: rows = [], isLoading } = useEmployees();
  const invalidateEmployees = useInvalidateEmployees();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState("asc");
  const [addOpen, setAddOpen] = useState(false);
  const [editRow, setEditRow] = useState(null);
  const fileRef = useRef();
  const [lastCreds, setLastCreds] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErrors, setUploadErrors] = useState([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attOverrideRow, setAttOverrideRow] = useState(null);
  const [attDate, setAttDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [attStatus, setAttStatus] = useState("in");
  const [attForce, setAttForce] = useState(true);
  const [attSaving, setAttSaving] = useState(false);
  const addForm = useForm({
    resolver: zodResolver(employeeCreateSchema),
    defaultValues: emptyAddForm,
  });
  const editForm = useForm({
    resolver: zodResolver(employeeEditSchema),
    defaultValues: emptyEditForm,
  });

  useEffect(() => {
    if (!editRow) return;
    editForm.reset({
      name: editRow.name || "",
      employee_code: editRow.employee_code || "",
      email: editRow.email || "",
      department: editRow.department || "",
      phone: editRow.phone || "",
      role: editRow.role || "employee",
      new_password: "",
    });
  }, [editRow, editForm]);

  useEffect(() => { setPage(0); }, [q, roleFilter, statusFilter]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir("asc");
  };

  const sortAria = (key) => {
    if (sortKey !== key) return "none";
    return sortDir === "asc" ? "ascending" : "descending";
  };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    let list = rows;
    if (s) {
      list = list.filter((r) =>
        r.name.toLowerCase().includes(s)
        || (r.employee_code || "").toLowerCase().includes(s)
        || r.email.toLowerCase().includes(s)
        || (r.department || "").toLowerCase().includes(s),
      );
    }
    if (roleFilter !== "all") list = list.filter((r) => r.role === roleFilter);
    if (statusFilter !== "all") list = list.filter((r) => r.status === statusFilter);
    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = (a[sortKey] ?? "").toString().toLowerCase();
      const bv = (b[sortKey] ?? "").toString().toLowerCase();
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }, [rows, q, roleFilter, statusFilter, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = useMemo(
    () => filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [filtered, page],
  );

  const load = () => invalidateEmployees();

  const addOne = addForm.handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      const payload = {
        name: values.name.trim(),
        employee_code: values.employee_code.trim(),
        email: values.email,
        department: values.department.trim(),
        phone: (values.phone || "").trim(),
        role: values.role,
      };
      const { data } = await client.post("/admin/employees", payload);
      toast.success(`Added ${payload.name} (${ROLE_LABELS[payload.role] || payload.role})`);
      setLastCreds([{ email: payload.email, name: payload.name, temp_password: data.temp_password }]);
      addForm.reset(emptyAddForm);
      setAddOpen(false);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to add");
    } finally {
      setSubmitting(false);
    }
  });

  const saveEdit = editForm.handleSubmit(async (values) => {
    if (!editRow) return;
    setSavingEdit(true);
    try {
      const payload = {
        name: values.name.trim(),
        employee_code: values.employee_code.trim(),
        email: values.email,
        department: values.department.trim(),
        phone: (values.phone || "").trim(),
        role: values.role,
      };
      if (values.new_password?.trim()) {
        payload.new_password = values.new_password.trim();
      }
      await client.patch(`/admin/employees/${editRow.id}`, payload);
      toast.success(`Updated ${payload.name}`);
      setEditRow(null);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to update");
    } finally {
      setSavingEdit(false);
    }
  });

  const activate = async (r) => {
    try {
      await client.patch(`/admin/employees/${r.id}`, { status: "active" });
      toast.success("Activated");
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to activate");
    }
  };

  const openAttendanceOverride = (r) => {
    setAttOverrideRow(r);
    setAttStatus("in");
    setAttForce(true);
    fetchBusinessToday()
      .then((today) => setAttDate(today))
      .catch(() => setAttDate(format(new Date(), "yyyy-MM-dd")));
  };

  const saveAttendanceOverride = async () => {
    if (!attOverrideRow || !attDate) return;
    setAttSaving(true);
    try {
      await client.post(`/admin/employees/${attOverrideRow.id}/attendance`, {
        date: attDate,
        status: attStatus,
        force: attForce,
      });
      toast.success(
        `Set ${attOverrideRow.name} to ${attStatus === "in" ? "Coming in" : "Not coming"} on ${attDate}`,
      );
      setAttOverrideRow(null);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Override failed");
    } finally {
      setAttSaving(false);
    }
  };

  const runConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, row } = confirmAction;
    setSubmitting(true);
    try {
      if (type === "deactivate") {
        await client.patch(`/admin/employees/${row.id}`, { status: "inactive" });
        toast.success("Deactivated");
        setConfirmAction(null);
        load();
        return;
      }
      if (type === "delete") {
        await client.delete(`/admin/employees/${row.id}`);
        toast.success(`Deleted ${row.name}`);
        setConfirmAction(null);
        load();
        return;
      }
      if (type === "regen") {
        const { data } = await client.post(`/admin/employees/${row.id}/regenerate-password`);
        setLastCreds([{ email: row.email, name: row.name, temp_password: data.temp_password }]);
        toast.success("Temp password sent");
        setConfirmAction(null);
        return;
      }
      if (type === "mfa-reset") {
        await client.post(`/admin/employees/${row.id}/mfa-reset`);
        toast.success("MFA cleared — admin must re-enroll on next sign-in");
        setConfirmAction(null);
        load();
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Action failed");
    } finally {
      setSubmitting(false);
    }
  };

  const upload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const name = (f.name || "").toLowerCase();
    if (!name.endsWith(".csv") && !name.endsWith(".xlsx") && !name.endsWith(".xlsm")) {
      toast.error("Upload a .csv, .xlsx, or .xlsm file");
      e.target.value = "";
      return;
    }
    const maxBytes = 2 * 1024 * 1024;
    if (f.size > maxBytes) {
      toast.error("File too large (max 2 MB)");
      e.target.value = "";
      return;
    }
    if (uploading) return;
    setUploading(true);
    setUploadErrors([]);
    const fd = new FormData();
    fd.append("file", f);
    try {
      const { data } = await client.post("/admin/employees/bulk-upload", fd, { headers: { "Content-Type": "multipart/form-data" } });
      const updated = data.updated_count || 0;
      toast.success(`Created ${data.created_count}, updated ${updated} (${data.errors?.length || 0} errors)`);
      setLastCreds(data.credentials || []);
      setUploadErrors(Array.isArray(data.errors) ? data.errors : []);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Bulk upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const copy = (text) => { navigator.clipboard.writeText(text); toast.success("Copied"); };

  return (
    <div className="admin-surface max-w-7xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <div className="flex flex-wrap justify-between gap-3 mb-6">
        <h1 className="font-semibold">Employees</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search name, code, email..." value={q} onChange={(e) => setQ(e.target.value)} className="pl-8 w-64" data-testid="admin-employees-search-input" />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
            aria-label="Filter by role"
            data-testid="admin-employees-role-filter"
          >
            <option value="all">All roles</option>
            {USER_ROLES.map((role) => (
              <option key={role} value={role}>{ROLE_LABELS[role]}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
            aria-label="Filter by status"
            data-testid="admin-employees-status-filter"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <a href="/employee-bulk-upload-template.csv" download data-testid="admin-employees-template-download">
            <Button type="button" variant="outline"><Download size={14} className="mr-1" /> Sample CSV</Button>
          </a>
          <input ref={fileRef} type="file" accept=".csv,.xlsx,.xlsm" hidden onChange={upload} data-testid="admin-employees-csv-file" />
          <Button variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()} data-testid="admin-employees-csv-upload-button"><Upload size={14} className="mr-1" /> {uploading ? "Uploading…" : "Bulk upload"}</Button>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild><Button data-testid="admin-add-employee-button"><UserPlus size={14} className="mr-1" /> Add</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Add user</DialogTitle></DialogHeader>
              <Form {...addForm}>
                <form onSubmit={addOne} className="space-y-3" data-testid="admin-add-employee-form">
                  <UserFormFields form={addForm} idPrefix="add-emp" />
                  <DialogFooter><Button type="submit" disabled={submitting} data-testid="add-emp-submit">{submitting ? "Creating…" : "Create"}</Button></DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="text-xs text-muted-foreground mb-3">
        Upload <span className="font-mono">.xlsx</span> or <span className="font-mono">.csv</span> with columns:{" "}
        <span className="font-mono">name, employee_code, email, department</span> (phone and role optional:{" "}
        <span className="font-mono">employee|counter|admin</span>). Matching emails update existing users; new rows get temp passwords.
      </div>

      {uploadErrors.length > 0 && (
        <div className="mb-4 signal-banner signal-banner-destructive p-4">
          <div className="text-sm font-semibold mb-2">Bulk upload row errors</div>
          <div className="space-y-1 max-h-48 overflow-auto">
            {uploadErrors.map((err) => (
              <div key={`${err.row}-${err.error}`} className="text-xs text-muted-foreground">
                Row {err.row}: {err.error}
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setUploadErrors([])}>Dismiss</Button>
          </div>
        </div>
      )}

      {lastCreds && lastCreds.length > 0 && (
        <div className="mb-4 signal-banner signal-banner-exception p-4">
          <div className="text-sm font-semibold mb-2">Temp passwords (share in case emails are not delivered)</div>
          <div className="space-y-1">
            {lastCreds.map((c) => (
              <div key={c.email} className="flex items-center justify-between text-xs">
                <div>{c.name} — <span className="font-mono">{c.email}</span></div>
                <div className="flex items-center gap-2">
                  <span className="font-mono bg-card px-2 py-0.5 border border-border">{c.temp_password}</span>
                  <Button size="sm" variant="ghost" onClick={() => copy(c.temp_password)} aria-label={`Copy password for ${c.email}`}><Copy size={12} /></Button>
                </div>
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setLastCreds(null)}>Dismiss</Button>
          </div>
        </div>
      )}

      <div className="admin-surface">
        <div className="admin-table-wrap">
          <table className="w-full text-sm" data-testid="admin-employees-table">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2 px-3 font-medium" aria-sort={sortAria("name")}>
                  <button type="button" className="font-medium uppercase tracking-wide hover:text-foreground" onClick={() => handleSort("name")}>
                    Name{sortKey === "name" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
                <th className="py-2 px-3 font-medium" aria-sort={sortAria("employee_code")}>
                  <button type="button" className="font-medium uppercase tracking-wide hover:text-foreground" onClick={() => handleSort("employee_code")}>
                    Code{sortKey === "employee_code" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
                <th className="py-2 px-3 font-medium cq-optional">Email</th>
                <th className="py-2 px-3 font-medium cq-optional">Dept</th>
                <th className="py-2 px-3 font-medium" aria-sort={sortAria("role")}>
                  <button type="button" className="font-medium uppercase tracking-wide hover:text-foreground" onClick={() => handleSort("role")}>
                    Role{sortKey === "role" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
                <th className="py-2 px-3 font-medium" aria-sort={sortAria("status")}>
                  <button type="button" className="font-medium uppercase tracking-wide hover:text-foreground" onClick={() => handleSort("status")}>
                    Status{sortKey === "status" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
                <th className="py-2 px-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && paged.length === 0 && (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="border-t border-border/70">
                    <td className="py-2.5 px-3"><Skeleton className="h-4 w-28" /></td>
                    <td className="py-2.5 px-3"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3 cq-optional"><Skeleton className="h-4 w-36" /></td>
                    <td className="py-2.5 px-3 cq-optional"><Skeleton className="h-4 w-20" /></td>
                    <td className="py-2.5 px-3"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3"><Skeleton className="h-4 w-14" /></td>
                    <td className="py-2.5 px-3"><Skeleton className="h-4 w-20" /></td>
                  </tr>
                ))
              )}
              {paged.map((r) => (
                <tr key={r.id} className="border-t border-border/70">
                  <td className="py-2.5 px-3 font-medium">{r.name}</td>
                  <td className="py-2.5 px-3 font-mono text-xs tabular-nums">{r.employee_code}</td>
                  <td className="py-2.5 px-3 cq-optional">{r.email}</td>
                  <td className="py-2.5 px-3 cq-optional">{r.department}</td>
                  <td className="py-2.5 px-3"><Badge variant="outline">{ROLE_LABELS[r.role] || r.role}</Badge></td>
                  <td className="py-2.5 px-3">
                    <Badge variant={r.status === "active" ? "success" : "outline"}>
                      {r.status}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditRow(r)} title="Edit user" aria-label={`Edit ${r.name}`} data-testid={`edit-emp-${r.id}`}>
                        <Pencil size={13} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openAttendanceOverride(r)}
                        title="Late arrival / attendance"
                        aria-label={`Late arrival or attendance for ${r.name}`}
                        data-testid={`att-override-emp-${r.id}`}
                      >
                        <CalendarDays size={13} />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmAction({ type: "regen", row: r })} title="Regenerate password" aria-label={`Regenerate password for ${r.name}`}><RotateCcw size={13} /></Button>
                      {r.role === "admin" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmAction({ type: "mfa-reset", row: r })}
                          title="Reset MFA"
                          aria-label={`Reset MFA for ${r.name}`}
                          data-testid={`mfa-reset-emp-${r.id}`}
                        >
                          <ShieldOff size={13} />
                        </Button>
                      )}
                      {r.status === "active" ? (
                        <Button size="sm" variant="ghost" onClick={() => setConfirmAction({ type: "deactivate", row: r })} title="Deactivate (soft delete)" aria-label={`Deactivate ${r.name}`}><UserX size={13} /></Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => activate(r)} title="Reactivate" aria-label={`Reactivate ${r.name}`}><CheckCircle2 size={13} /></Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setConfirmAction({ type: "delete", row: r })} title="Delete permanently" aria-label={`Delete ${r.name}`} data-testid={`delete-emp-${r.id}`}>
                        <Trash2 size={13} className="text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && filtered.length === 0 && <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">No employees found</td></tr>}
            </tbody>
          </table>
        </div>
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 py-3 text-sm">
            <span className="text-muted-foreground">
              {filtered.length} users · page {page + 1} of {pageCount}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={Boolean(editRow)} onOpenChange={(open) => { if (!open) setEditRow(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit user</DialogTitle></DialogHeader>
          <Form {...editForm}>
            <form onSubmit={saveEdit} className="space-y-3" data-testid="admin-edit-employee-form">
              <UserFormFields form={editForm} idPrefix="edit-emp" />
              <FormField control={editForm.control} name="new_password" render={({ field }) => (
                <FormItem>
                  <FormLabel>New password (optional)</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      type="password"
                      autoComplete="new-password"
                      placeholder="Leave blank to keep current"
                      maxLength={128}
                      data-testid="edit-emp-password"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditRow(null)}>Cancel</Button>
                <Button type="submit" disabled={savingEdit} data-testid="edit-emp-submit">
                  {savingEdit ? "Saving…" : "Save"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(confirmAction)} onOpenChange={(open) => { if (!open) setConfirmAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.type === "deactivate"
                ? "Deactivate user?"
                : confirmAction?.type === "delete"
                  ? "Delete user permanently?"
                  : confirmAction?.type === "mfa-reset"
                    ? "Reset authenticator MFA?"
                    : "Regenerate password?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === "deactivate"
                ? `Deactivate ${confirmAction?.row?.name}? They cannot sign in; past records are preserved. You can reactivate later.`
                : confirmAction?.type === "delete"
                  ? `Permanently delete ${confirmAction?.row?.name}? This removes the account. Meal history may retain orphaned IDs.`
                  : confirmAction?.type === "mfa-reset"
                    ? `Clear MFA for ${confirmAction?.row?.name}? Their sessions end and they must enroll a new authenticator on next sign-in.`
                    : `Regenerate temp password for ${confirmAction?.row?.name}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runConfirmAction} disabled={submitting}>
              {submitting ? "Working…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={Boolean(attOverrideRow)} onOpenChange={(open) => { if (!open) setAttOverrideRow(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Late arrival / attendance — {attOverrideRow?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3" data-testid="admin-attendance-override-form">
            <p className="text-sm text-muted-foreground">
              Use Coming in when they should be in kitchen headcount (late after cutoff, weekend, or correction). Prefer this before they collect. Weekday plates-only → counter or self walk-in, not this screen.
            </p>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="att-override-date">Date</label>
              <Input
                id="att-override-date"
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                data-testid="att-override-date"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="att-override-status">Status</label>
              <select
                id="att-override-status"
                value={attStatus}
                onChange={(e) => setAttStatus(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                data-testid="att-override-status"
                aria-label="Attendance status"
              >
                <option value="in">Coming in</option>
                <option value="out">Not coming</option>
              </select>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={attForce}
                onChange={(e) => setAttForce(e.target.checked)}
                data-testid="att-override-force"
              />
              <span>
                Force override (required after cutoff, holidays, past dates, or when they already collected)
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAttOverrideRow(null)}>Cancel</Button>
            <Button
              type="button"
              disabled={attSaving || !attDate}
              onClick={saveAttendanceOverride}
              data-testid="att-override-submit"
            >
              {attSaving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
