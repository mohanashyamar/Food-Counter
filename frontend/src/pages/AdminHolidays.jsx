import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { fetchBusinessToday } from "../lib/business-date";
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

export default function AdminHolidays() {
  const [rows, setRows] = useState([]);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);

  const load = async () => { const { data } = await client.get("/holidays"); setRows(data); };
  useEffect(() => {
    load();
    fetchBusinessToday().then(setDate).catch(() => {});
  }, []);

  const add = async () => {
    try { await client.post("/admin/holidays", { date, reason }); toast.success("Holiday added"); setReason(""); load(); }
    catch (err) { toast.error(err?.response?.data?.detail || "Failed"); }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    await client.delete(`/admin/holidays/${pendingDelete.id}`);
    setPendingDelete(null);
    load();
  };

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="text-3xl font-display font-semibold mb-6">Holidays</h1>
      <Card className="mb-4">
        <CardHeader><CardTitle>Add holiday</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="holiday-date" /></div>
          <div className="space-y-1.5 flex-1"><Label>Reason (optional)</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} data-testid="holiday-reason" placeholder="Independence Day" /></div>
          <Button onClick={add} data-testid="holiday-add"><Plus size={14} className="mr-1" /> Add</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Configured holidays</CardTitle></CardHeader>
        <CardContent>
          {rows.length === 0 ? <div className="text-sm text-muted-foreground">None yet</div> : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between border rounded-lg px-3 py-2">
                  <div>
                    <div className="font-medium text-sm">{r.date}</div>
                    <div className="text-xs text-muted-foreground">{r.reason || "—"}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setPendingDelete(r)}
                    data-testid={`holiday-del-${r.date}`}
                    aria-label={`Delete holiday ${r.date}`}
                  >
                    <Trash2 size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete holiday?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove {pendingDelete?.date}{pendingDelete?.reason ? ` (${pendingDelete.reason})` : ""} from the holiday list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
