import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "./ui/dialog";
import { Input } from "./ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "./ui/form";
import { Checkbox } from "./ui/checkbox";
import client from "../lib/api";
import { toast } from "sonner";
import { CalendarPlus, Loader2 } from "lucide-react";
import { addDays, format } from "date-fns";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";
import { bulkRegisterSchema } from "../lib/schemas/auth";

export default function BulkRegisterDialog({ onDone }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const form = useForm({
    resolver: zodResolver(bulkRegisterSchema),
    defaultValues: {
      start: "",
      end: "",
      excludeHolidays: true,
      includeWeekends: false,
    },
  });

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => {
        const base = parseIsoDateLocal(today);
        form.reset({
          start: format(base, "yyyy-MM-dd"),
          end: format(addDays(base, 4), "yyyy-MM-dd"),
          excludeHolidays: true,
          includeWeekends: false,
        });
      })
      .catch(() => {});
  }, [form]);

  const submit = form.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const { data } = await client.post("/attendance/bulk", {
        start_date: values.start,
        end_date: values.end,
        exclude_holidays: values.excludeHolidays,
        include_weekends: values.includeWeekends,
      });
      toast.success(`Marked in for ${data.created} day${data.created === 1 ? "" : "s"}${data.skipped?.length ? ` (${data.skipped.length} skipped)` : ""}`);
      setOpen(false);
      onDone?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Bulk declaration failed");
    } finally {
      setLoading(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full" data-testid="bulk-register-open-button">
          <CalendarPlus size={16} className="mr-2" /> Mark in for a date range
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Mark in office for multiple days</DialogTitle></DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="start" render={({ field }) => (
                <FormItem>
                  <FormLabel>Start date</FormLabel>
                  <FormControl><Input type="date" {...field} data-testid="bulk-register-start-date" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="end" render={({ field }) => (
                <FormItem>
                  <FormLabel>End date</FormLabel>
                  <FormControl><Input type="date" {...field} data-testid="bulk-register-end-date" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
            <div className="space-y-2">
              <FormField control={form.control} name="excludeHolidays" render={({ field }) => (
                <label className="flex items-center gap-2">
                  <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(!!v)} data-testid="bulk-exclude-holidays" />
                  <span className="text-sm">Skip holidays</span>
                </label>
              )} />
              <FormField control={form.control} name="includeWeekends" render={({ field }) => (
                <label className="flex items-center gap-2">
                  <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(!!v)} data-testid="bulk-include-saturday" />
                  <span className="text-sm">Include Saturday</span>
                </label>
              )} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={loading} data-testid="bulk-register-submit-button">
                {loading ? <><Loader2 size={16} className="mr-2 animate-spin" /> Saving...</> : "Mark in"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
