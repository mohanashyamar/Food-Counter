import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Save, Clock } from "lucide-react";

export default function AdminMealsConfig() {
  const [cutoff, setCutoff] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await client.get("/attendance-config");
      setCutoff(data.attendance_cutoff);
    } catch {
      toast.error("Failed to load attendance cutoff");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await client.patch("/admin/attendance-config", { cutoff_time: cutoff });
      toast.success("Attendance cutoff updated");
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="text-3xl font-display font-semibold mb-2">Attendance cutoff</h1>
      <p className="text-sm text-muted-foreground mb-6">
        One daily deadline for employees to declare they're in office. After this time the kitchen headcount locks for the day.
      </p>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Clock size={16} /> Daily "in office" cutoff</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>Cutoff time (HH:MM)</Label>
            <Input
              type="time"
              value={cutoff}
              disabled={loading}
              onChange={(e) => setCutoff(e.target.value)}
              data-testid="attendance-cutoff-input"
            />
          </div>
          <Button onClick={save} disabled={loading || saving || !cutoff} data-testid="attendance-cutoff-save">
            <Save size={14} className="mr-1" /> {saving ? "Saving..." : "Save"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
