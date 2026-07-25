import React, { useEffect, useState } from "react";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "../components/ui/dialog";
import { Mail } from "lucide-react";

export default function AdminEmailsLog() {
  const [rows, setRows] = useState([]);
  const [preview, setPreview] = useState(null);
  useEffect(() => { client.get("/admin/emails-log").then((r) => setRows(r.data)); }, []);
  return (
    <div className="max-w-4xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="text-3xl font-display font-semibold mb-2">Emails log</h1>
      <p className="text-sm text-muted-foreground mb-4">Emails sent via SendGrid. In this preview environment, delivery is in sandbox mode; use the temp passwords shown on the Employees page to help users log in.</p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <div className="flex justify-between items-center">
                <CardTitle className="text-sm flex items-center gap-2"><Mail size={14} /> {r.subject}</CardTitle>
                <div className="flex gap-2">
                  {r.sandbox && <Badge variant="outline">SANDBOX</Badge>}
                  <Badge className={r.sent_ok ? "bg-[color:hsl(var(--success))] text-[color:hsl(var(--success-foreground))]" : "bg-destructive text-destructive-foreground"}>{r.sent_ok ? "sent" : "failed"}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex items-center justify-between">
              <div className="text-xs text-muted-foreground">To: {r.to}</div>
              <Button size="sm" variant="ghost" onClick={() => setPreview(r)}>Preview</Button>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && <div className="text-sm text-muted-foreground text-center py-8">No emails yet</div>}
      </div>
      <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
        <DialogContent className="max-w-xl"><DialogHeader><DialogTitle>{preview?.subject}</DialogTitle></DialogHeader>
          <div className="text-xs text-muted-foreground mb-2">To: {preview?.to}</div>
          <iframe
            title="Email preview"
            sandbox=""
            className="w-full min-h-[320px] border rounded-md bg-white"
            srcDoc={preview?.html || ""}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
