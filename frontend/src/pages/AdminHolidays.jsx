import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { fetchBusinessToday } from "../lib/business-date";
import { holidayCreateSchema } from "../lib/schemas/auth";
import { Skeleton } from "../components/ui/skeleton";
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const form = useForm({
    resolver: zodResolver(holidayCreateSchema),
    defaultValues: { date: "", reason: "" },
  });

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await client.get("/holidays");
      setRows(data);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    fetchBusinessToday()
      .then((today) => form.setValue("date", today))
      .catch(() => {});
  }, [form]);

  const add = form.handleSubmit(async (values) => {
    if (saving) return;
    setSaving(true);
    try {
      await client.post("/admin/holidays", {
        date: values.date,
        reason: (values.reason || "").trim(),
      });
      toast.success("Holiday added");
      form.setValue("reason", "");
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed");
    } finally {
      setSaving(false);
    }
  });

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    await client.delete(`/admin/holidays/${pendingDelete.id}`);
    setPendingDelete(null);
    load();
  };

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="font-semibold mb-6">Holidays</h1>
      <Card className="mb-4">
        <CardHeader><CardTitle>Add holiday</CardTitle></CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={add} className="flex flex-wrap items-end gap-3">
              <FormField control={form.control} name="date" render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl><Input type="date" {...field} data-testid="holiday-date" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="reason" render={({ field }) => (
                <FormItem className="flex-1 min-w-[12rem]">
                  <FormLabel>Reason (optional)</FormLabel>
                  <FormControl><Input {...field} data-testid="holiday-reason" placeholder="Independence Day" maxLength={200} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <Button type="submit" disabled={saving} data-testid="holiday-add">
                <Plus size={14} className="mr-1" /> {saving ? "Adding…" : "Add"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Configured holidays</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading holidays">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-muted-foreground">None yet</div>
          ) : (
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
