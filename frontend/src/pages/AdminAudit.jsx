import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";

export default function AdminAudit() {
  const [rows, setRows] = useState([]);
  useEffect(() => { client.get("/admin/audit-log").then((r) => setRows(r.data)); }, []);
  return (
    <div className="max-w-4xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="text-3xl font-display font-semibold mb-6">Audit log</h1>
      <Card><CardContent className="p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60"><tr className="text-left"><th className="py-2 px-3">Time</th><th className="py-2 px-3">Action</th><th className="py-2 px-3">Entity</th><th className="py-2 px-3">Actor</th><th className="py-2 px-3">Meta</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t">
                <td className="py-2 px-3 font-mono text-xs whitespace-nowrap">{r.ts?.slice(0, 19).replace("T", " ")}</td>
                <td className="py-2 px-3"><Badge variant="outline">{r.action}</Badge></td>
                <td className="py-2 px-3 font-mono text-xs">{r.entity}</td>
                <td className="py-2 px-3 font-mono text-xs">{r.actor_id?.slice(0, 8)}</td>
                <td className="py-2 px-3 text-xs text-muted-foreground">{JSON.stringify(r.meta)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-muted-foreground">No entries yet</td></tr>}
          </tbody>
        </table>
      </CardContent></Card>
    </div>
  );
}
