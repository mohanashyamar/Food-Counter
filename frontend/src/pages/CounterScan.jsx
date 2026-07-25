import React, { useEffect, useRef, useState } from "react";
import client from "../lib/api";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from "../components/ui/drawer";
import { Search, CheckCircle2, XCircle, UserPlus, Coffee, UtensilsCrossed, Cookie, RefreshCw, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { format, parseISO } from "date-fns";
import QRCode from "react-qr-code";
import { fetchBusinessToday, isWeekendIso, parseIsoDateLocal } from "../lib/business-date";
import { isDuplicateScan } from "../lib/scanDedup";
import { PasskeyEnrollBanner } from "../components/PasskeyEnrollBanner";

const MEALS = [
  { key: "breakfast", label: "Breakfast", icon: Coffee },
  { key: "lunch", label: "Lunch", icon: UtensilsCrossed },
  { key: "snacks", label: "Snacks", icon: Cookie },
];

const COLLECT_URL = `${window.location.origin}/collect`;

export default function CounterScan() {
  const [meal, setMeal] = useState("lunch");
  const [recent, setRecent] = useState([]);
  const [result, setResult] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [businessDate, setBusinessDate] = useState("");
  const [busyAction, setBusyAction] = useState(null);
  const lastActionRef = useRef(null);
  const walkinsBlocked = businessDate ? isWeekendIso(businessDate) : false;

  useEffect(() => {
    fetchBusinessToday().then(setBusinessDate).catch(() => setBusinessDate(""));
  }, []);

  const loadRecent = async () => {
    try {
      const { data } = await client.get(`/counter/recent?meal=${meal}&limit=30`);
      setRecent(data);
    } catch {
      /* ignore transient poll errors */
    }
  };

  useEffect(() => {
    loadRecent();
    const t = setInterval(loadRecent, 4000);
    return () => clearInterval(t);
  }, [meal]);

  const handleResult = (data) => {
    setResult(data);
    if (data.status === "ok") {
      toast.success(data.message);
      loadRecent();
    } else if (data.status === "duplicate") toast.warning(data.message);
    else if (data.status === "walkin_required") toast("Walk-in required", { description: data.employee?.name });
    else if (data.status === "walkin_blocked") toast.error(data.message);
    else toast.error(data.message);
  };

  const doWalkin = async () => {
    if (!result?.employee || busyAction || !businessDate) return;
    const token = `walkin:${result.employee.id}:${meal}:${businessDate}`;
    const now = Date.now();
    if (isDuplicateScan(lastActionRef.current, token, now)) return;
    lastActionRef.current = { token, ts: now };
    setBusyAction("walkin");
    try {
      const { data } = await client.post("/counter/walkin", { employee_id: result.employee.id, meal, date: businessDate });
      handleResult(data);
    } catch {
      toast.error("Failed to add walk-in");
    } finally {
      setBusyAction(null);
    }
  };

  const searchEmp = async (v) => {
    setQ(v);
    if (v.length < 2) {
      setCandidates([]);
      return;
    }
    const { data } = await client.get(`/counter/lookup?q=${encodeURIComponent(v)}`);
    setCandidates(data);
  };

  const manualCheckIn = async (emp) => {
    if (busyAction) return;
    const token = `manual:${emp.id}:${meal}`;
    const now = Date.now();
    if (isDuplicateScan(lastActionRef.current, token, now)) return;
    lastActionRef.current = { token, ts: now };
    setBusyAction(emp.id);
    try {
      const { data } = await client.post("/counter/manual", { employee_id: emp.id, meal });
      handleResult(data);
      setSearchOpen(false);
    } catch {
      toast.error("Check-in failed");
    } finally {
      setBusyAction(null);
    }
  };

  const dateLabel = businessDate
    ? format(parseIsoDateLocal(businessDate), "EEE, d MMM")
    : format(new Date(), "EEE, d MMM");

  return (
    <div className="min-h-dvh bg-background" data-testid="counter-scan-page">
      <div className="px-4 py-4 border-b bg-card sticky top-0 z-10">
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <div>
            <h1 className="text-xl font-display font-semibold">Food Counter</h1>
            <div className="text-xs text-muted-foreground">{dateLabel} • {walkinsBlocked ? "Weekend: walk-ins disabled" : "Walk-ins allowed"}</div>
          </div>
          <div className="flex gap-2">
            {MEALS.map((m) => (
              <Button key={m.key} size="sm" variant={meal === m.key ? "default" : "outline"} onClick={() => setMeal(m.key)} data-testid={`counter-meal-${m.key}`}>
                <m.icon size={14} className="mr-1" /> {m.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-md mx-auto px-4 py-4 space-y-4">
        <PasskeyEnrollBanner sharedDeviceWarning />
        <Card data-testid="counter-collect-qr-card">
          <CardContent className="flex flex-col items-center gap-3 py-5">
            <div className="text-center">
              <div className="font-medium">Scan to collect</div>
              <div className="text-muted-foreground text-xs mt-0.5">
                Point your phone camera at this QR, sign in, and pick your meal.
              </div>
            </div>
            <div className="rounded-xl bg-white p-4 shadow-sm" aria-label={`QR code for ${COLLECT_URL}`}>
              <QRCode value={COLLECT_URL} size={220} level="M" bgColor="#ffffff" fgColor="#1c1917" />
            </div>
            <div className="text-[11px] text-muted-foreground font-mono text-center break-all px-2">{COLLECT_URL}</div>
          </CardContent>
        </Card>

        <Button variant="outline" className="w-full" onClick={() => setSearchOpen(true)} data-testid="counter-scanner-manual-search-button">
          <Search size={14} className="mr-1" /> Manual check-in / walk-in
        </Button>

        <AnimatePresence>
          {result && result.employee && (result.status === "walkin_required" || result.status === "walkin_blocked") && (
            <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base flex items-center gap-2">
                      {result.status === "walkin_blocked" ? <XCircle className="text-destructive" size={18} /> : <UserPlus className="text-primary" size={18} />}
                      {result.message}
                    </CardTitle>
                    <Badge variant="outline">{meal}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-sm">
                    <div className="font-medium">{result.employee.name}</div>
                    <div className="text-xs text-muted-foreground font-mono">{result.employee.employee_code}</div>
                  </div>
                  {result.status === "walkin_required" && !walkinsBlocked && (
                    <Button className="w-full" onClick={doWalkin} disabled={!!busyAction} data-testid="counter-confirm-walkin">
                      {busyAction === "walkin" ? <Loader2 size={14} className="mr-1 animate-spin" /> : <UserPlus size={14} className="mr-1" />}
                      Add walk-in & collect
                    </Button>
                  )}
                  {result.status === "walkin_required" && walkinsBlocked && (
                    <div className="text-xs text-destructive">Walk-ins are not allowed on Saturday or Sunday.</div>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-medium text-muted-foreground">Recently collected</h2>
            <Button size="sm" variant="ghost" onClick={loadRecent} aria-label="Refresh recently collected" data-testid="counter-recent-refresh"><RefreshCw size={14} /></Button>
          </div>
          <div className="space-y-2" aria-live="polite">
            <AnimatePresence initial={false}>
              {recent.map((r) => (
                <motion.div key={r.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Card data-testid={`counter-recent-${r.employee_code}`}>
                    <CardContent className="flex items-center justify-between py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <CheckCircle2 size={18} className="text-[color:hsl(var(--success))] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{r.name}</div>
                          <div className="text-xs text-muted-foreground font-mono truncate">{r.employee_code}{r.department ? ` · ${r.department}` : ""}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {r.is_walk_in && <Badge className="bg-[color:hsl(var(--warning))] text-[color:hsl(var(--warning-foreground))]">Walk-in</Badge>}
                        <span className="text-[11px] text-muted-foreground tabular-nums">{r.scanned_at ? format(parseISO(r.scanned_at), "HH:mm") : ""}</span>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              ))}
            </AnimatePresence>
            {recent.length === 0 && (
              <Card><CardContent className="py-8 text-center text-muted-foreground text-sm">No collections yet for {meal}.</CardContent></Card>
            )}
          </div>
        </div>
      </div>

      <Drawer open={searchOpen} onOpenChange={setSearchOpen}>
        <DrawerContent>
          <DrawerHeader><DrawerTitle>Manual check-in</DrawerTitle></DrawerHeader>
          <div className="px-4 pb-4 space-y-3">
            <div className="space-y-1.5">
              <Label>Search by name, code or email</Label>
              <Input autoFocus value={q} onChange={(e) => searchEmp(e.target.value)} data-testid="counter-search-input" />
            </div>
            <div className="max-h-72 overflow-auto space-y-1">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={!!busyAction}
                  onClick={() => manualCheckIn(c)}
                  className="w-full text-left border rounded-lg p-2 hover:bg-muted disabled:opacity-50"
                  data-testid={`counter-candidate-${c.employee_code}`}
                >
                  <div className="font-medium text-sm">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.employee_code} · {c.department}</div>
                </button>
              ))}
              {q.length >= 2 && candidates.length === 0 && <div className="text-xs text-muted-foreground text-center py-4">No matches</div>}
            </div>
          </div>
          <DrawerFooter><Button variant="ghost" onClick={() => setSearchOpen(false)}>Close</Button></DrawerFooter>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
