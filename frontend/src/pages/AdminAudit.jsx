import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import client from "../lib/api";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEmployees } from "../hooks/use-employees";

const PAGE_SIZE = 50;

const ACTION_LABELS = {
  complete_setup: "Completed setup",
  add_employee: "Added user",
  update_employee: "Updated user",
  delete_employee: "Deleted user",
  deactivate_employee: "Deactivated user",
  activate_employee: "Activated user",
  regenerate_password: "Reset password",
  add_holiday: "Added holiday",
  delete_holiday: "Deleted holiday",
  update_attendance_cutoff: "Updated cutoff",
  update_settings: "Updated settings",
  test_email: "Sent test email",
  generate_vapid: "Rotated VAPID keys",
  mfa_enable: "Enabled MFA",
  webauthn_login: "Passkey sign-in",
  webauthn_enroll: "Enrolled passkey",
  webauthn_revoke: "Revoked passkey",
  bulk_upload: "Bulk upload",
};

/** Fields worth showing in the collapsed summary. */
const SUMMARY_META_KEYS = [
  "name",
  "role",
  "email",
  "department",
  "employee_code",
  "status",
  "password",
  "cutoff",
  "reason",
  "created",
  "updated",
  "errors",
  "from_email",
  "business_tz",
  "passkeys_enabled",
];

const formatMetaValue = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

const parseUserId = (entity) => {
  if (typeof entity !== "string") return null;
  if (entity.startsWith("user:")) return entity.slice(5);
  return null;
};

const resolvePerson = (row, usersById) => {
  const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
  const entityId = parseUserId(row.entity);
  const entityUser = (entityId && usersById[entityId]) || null;
  const actorUser = (row.actor_id && usersById[row.actor_id]) || null;

  let entityName = row.entity_label;
  if (!entityName || String(entityName).startsWith("user:")) {
    entityName =
      entityUser?.name ||
      meta.name ||
      (typeof row.entity === "string" && row.entity.startsWith("email:") ? row.entity.slice(6) : null) ||
      (typeof row.entity === "string" && row.entity.startsWith("holiday:") ? `Holiday ${row.entity.slice(8)}` : null) ||
      (row.entity === "employees" ? "Employees" : null) ||
      (row.entity === "app_settings" ? "Settings" : null) ||
      (row.entity === "attendance" ? "Attendance" : null) ||
      (typeof row.entity === "string" && row.entity.startsWith("webauthn:") ? "Passkey" : null) ||
      "Unknown";
  }

  const actorName = row.actor_name || actorUser?.name || "Unknown";
  const actorEmail = row.actor_email || actorUser?.email || null;
  const entityCode = entityUser?.employee_code || meta.employee_code || null;
  const entityEmail = entityUser?.email || meta.email || null;

  return {
    entityName,
    entityCode,
    entityEmail,
    entityId,
    actorName,
    actorEmail,
    actorId: row.actor_id || null,
  };
};

const metaEntries = (meta) => {
  const raw = meta && typeof meta === "object" ? meta : {};
  return Object.entries(raw)
    .map(([key, value]) => [key, formatMetaValue(value)])
    .filter(([, value]) => value !== null);
};

const summaryEntries = (meta) => {
  const entries = metaEntries(meta);
  const preferred = entries.filter(([key]) => SUMMARY_META_KEYS.includes(key));
  const list = preferred.length > 0 ? preferred : entries;
  return list.slice(0, 2);
};

export default function AdminAudit() {
  const [expanded, setExpanded] = useState(() => new Set());
  const [page, setPage] = useState(0);
  const { data: employees = [] } = useEmployees();
  const { data: rows = [], isLoading: loading } = useQuery({
    queryKey: ["admin-audit"],
    queryFn: async () => {
      const { data } = await client.get("/admin/audit-log");
      return Array.isArray(data) ? data : [];
    },
  });

  const usersById = useMemo(() => {
    const map = {};
    for (const u of employees) {
      if (u?.id) map[u.id] = u;
    }
    return map;
  }, [employees]);

  const toggleRow = (key) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const viewRows = useMemo(
    () => rows.map((row, index) => {
      const key = row.id || `${row.ts}-${row.action}-${row.entity}-${index}`;
      return { key, row, person: resolvePerson(row, usersById) };
    }),
    [rows, usersById],
  );

  const pageCount = Math.max(1, Math.ceil(viewRows.length / PAGE_SIZE));
  const paged = useMemo(
    () => viewRows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [viewRows, page],
  );

  useEffect(() => {
    setPage(0);
    setExpanded(new Set());
  }, [rows]);

  return (
    <div className="admin-surface max-w-5xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="font-semibold mb-1">Audit log</h1>
      <p className="text-sm text-muted-foreground mb-6">Who changed what. Expand a row for IDs and full detail.</p>
      <div className="admin-table-wrap">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="py-2 px-2 w-8 font-medium" aria-label="Expand" />
              <th className="py-2 px-3 font-medium">Time</th>
              <th className="py-2 px-3 font-medium">Action</th>
              <th className="py-2 px-3 font-medium">Subject</th>
              <th className="py-2 px-3 font-medium cq-optional">By</th>
              <th className="py-2 px-3 font-medium">Summary</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={`sk-${i}`} className="border-t border-border/70">
                  <td className="py-2 px-1"><Skeleton className="h-4 w-4" /></td>
                  <td className="py-2 px-3"><Skeleton className="h-4 w-24" /></td>
                  <td className="py-2 px-3"><Skeleton className="h-4 w-28" /></td>
                  <td className="py-2 px-3"><Skeleton className="h-4 w-32" /></td>
                  <td className="py-2 px-3 cq-optional"><Skeleton className="h-4 w-20" /></td>
                  <td className="py-2 px-3"><Skeleton className="h-4 w-40" /></td>
                </tr>
              ))
            )}
            {!loading && paged.map(({ key, row, person }) => {
              const isOpen = expanded.has(key);
              const summary = summaryEntries(row.meta);
              const allMeta = metaEntries(row.meta);
              return (
                <React.Fragment key={key}>
                  <tr className="border-t border-border/70 align-middle">
                    <td className="py-2 px-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? "Collapse details" : "Expand details"}
                        onClick={() => toggleRow(key)}
                      >
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </Button>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                      {row.ts?.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge variant="outline" className="font-normal">
                        {ACTION_LABELS[row.action] || row.action}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 font-medium">{person.entityName}</td>
                    <td className="py-2.5 px-3 cq-optional">{person.actorName}</td>
                    <td className="py-2.5 px-3 text-xs text-muted-foreground">
                      {summary.length === 0 ? (
                        <span>—</span>
                      ) : (
                        summary.map(([k, v]) => `${k} ${v}`).join(" · ")
                      )}
                      {allMeta.length > summary.length ? (
                        <span className="ml-1 text-muted-foreground/80">+{allMeta.length - summary.length}</span>
                      ) : null}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-t border-border/40 bg-muted/30">
                      <td colSpan={6} className="px-4 py-3 text-sm">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1">
                            <div className="text-xs uppercase tracking-wide text-muted-foreground">Subject</div>
                            <div>{person.entityName}</div>
                            {person.entityCode ? <div className="text-xs text-muted-foreground">Code {person.entityCode}</div> : null}
                            {person.entityEmail ? <div className="text-xs text-muted-foreground">{person.entityEmail}</div> : null}
                            {person.entityId ? (
                              <div className="text-[11px] font-mono text-muted-foreground break-all">id {person.entityId}</div>
                            ) : row.entity ? (
                              <div className="text-[11px] font-mono text-muted-foreground break-all">{row.entity}</div>
                            ) : null}
                          </div>
                          <div className="space-y-1">
                            <div className="text-xs uppercase tracking-wide text-muted-foreground">Actor</div>
                            <div>{person.actorName}</div>
                            {person.actorEmail ? <div className="text-xs text-muted-foreground">{person.actorEmail}</div> : null}
                            {person.actorId ? (
                              <div className="text-[11px] font-mono text-muted-foreground break-all">id {person.actorId}</div>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-4">
                          <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1">All changes</div>
                          {allMeta.length === 0 ? (
                            <div className="text-muted-foreground text-xs">No field details recorded.</div>
                          ) : (
                            <ul className="space-y-1 text-xs">
                              {allMeta.map(([k, v]) => (
                                <li key={k} className="break-words">
                                  <span className="text-muted-foreground">{k}</span>
                                  <span className="text-muted-foreground"> · </span>
                                  <span className="font-medium text-foreground">{v}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {!loading && viewRows.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center py-8 text-muted-foreground">No entries yet</td>
              </tr>
            )}
          </tbody>
        </table>
        {viewRows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 py-3 text-sm">
            <span className="text-muted-foreground">
              {viewRows.length} entries · page {page + 1} of {pageCount}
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
