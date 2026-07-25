import React, { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import client from "../lib/api";
import { toast } from "sonner";
import { CalendarPlus, Loader2 } from "lucide-react";
import { addDays, format } from "date-fns";
import { fetchBusinessToday, parseIsoDateLocal } from "../lib/business-date";

export default function BulkRegisterDialog({ onDone }) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [excludeHolidays, setExcludeHolidays] = useState(true);
  const [includeWeekends, setIncludeWeekends] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchBusinessToday()
      .then((today) => {
        const base = parseIsoDateLocal(today);
        setStart(format(base, "yyyy-MM-dd"));
        setEnd(format(addDays(base, 4), "yyyy-MM-dd"));
      })
      .catch(() => {});
  }, []);

  const submit = async () => {
    setLoading(true);
    try {
      const { data } = await client.post("/attendance/bulk", {
        start_date: start,
        end_date: end,
        exclude_holidays: excludeHolidays,
        include_weekends: includeWeekends,
      });
      toast.success(`Marked in for ${data.created} day${data.created === 1 ? "" : "s"}${data.skipped?.length ? ` (${data.skipped.length} skipped)` : ""}`);
      setOpen(false);
      onDone?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Bulk declaration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full" data-testid="bulk-register-open-button">
          <CalendarPlus size={16} className="mr-2" /> Mark in for a date range
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Mark in office for multiple days</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Start date</Label>
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} data-testid="bulk-register-start-date" />
            </div>
            <div className="space-y-1.5">
              <Label>End date</Label>
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="bulk-register-end-date" />
            </div>
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2">
              <Checkbox checked={excludeHolidays} onCheckedChange={(v) => setExcludeHolidays(!!v)} data-testid="bulk-exclude-holidays" />
              <span className="text-sm">Skip holidays</span>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={includeWeekends} onCheckedChange={(v) => setIncludeWeekends(!!v)} data-testid="bulk-include-saturday" />
              <span className="text-sm">Include Saturday</span>
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={loading} data-testid="bulk-register-submit-button">
            {loading ? <><Loader2 size={16} className="mr-2 animate-spin" /> Saving...</> : "Mark in"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
