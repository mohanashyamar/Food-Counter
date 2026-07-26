import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Mail } from "lucide-react";

export default function AdminEmailsLog() {
  const [preview, setPreview] = useState(null);
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["admin-emails-log"],
    queryFn: async () => {
      const { data } = await client.get("/admin/emails-log");
      return Array.isArray(data) ? data : [];
    },
  });

  return (
    <div className="admin-surface max-w-4xl mx-auto px-4 lg:px-8 py-6 lg:py-10">
      <h1 className="font-semibold mb-2">Emails log</h1>
      <p className="text-sm text-muted-foreground mb-4">
        Emails sent via SendGrid. In this preview environment, delivery is in sandbox mode; use the temp passwords shown on the Employees page to help users log in.
      </p>
      <div className="space-y-2">
        {isLoading && (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        )}
        {!isLoading && rows.map((r, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <div className="flex justify-between items-center">
                <CardTitle className="text-sm flex items-center gap-2"><Mail size={14} /> {r.subject}</CardTitle>
                <div className="flex gap-2">
                  {r.sandbox && <Badge variant="outline">SANDBOX</Badge>}
                  <Badge variant={r.sent_ok ? "success" : "destructive"}>{r.sent_ok ? "sent" : "failed"}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex items-center justify-between">
              <div className="text-xs text-muted-foreground">To: {r.to}</div>
              <Button size="sm" variant="ghost" onClick={() => setPreview(r)}>Preview</Button>
            </CardContent>
          </Card>
        ))}
        {!isLoading && rows.length === 0 && (
          <div className="text-sm text-muted-foreground text-center py-8 border-y border-border">No emails yet</div>
        )}
      </div>
      <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>{preview?.subject}</DialogTitle></DialogHeader>
          <div className="text-xs text-muted-foreground mb-2">To: {preview?.to}</div>
          {preview?.html_redacted || !preview?.html ? (
            <p className="text-sm text-muted-foreground py-8 text-center border border-border rounded-md">
              Preview unavailable (security-sensitive content)
            </p>
          ) : (
            <iframe
              title="Email preview"
              sandbox=""
              className="w-full min-h-[320px] border rounded-md bg-white"
              srcDoc={preview.html}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
