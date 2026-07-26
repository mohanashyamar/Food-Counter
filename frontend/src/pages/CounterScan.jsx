import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import debounce from "lodash/debounce";
import client from "../lib/api";
import { useAuth } from "../lib/auth";
import { useWebauthnStatus } from "../hooks/use-webauthn-status";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Badge } from "../components/ui/badge";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerFooter } from "../components/ui/drawer";
import {
  Search,
  CheckCircle2,
  XCircle,
  UserPlus,
  Coffee,
  UtensilsCrossed,
  Cookie,
  RefreshCw,
  Loader2,
  LogOut,
  Fingerprint,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { format, parseISO } from "date-fns";
import QRCode from "react-qr-code";
import { fetchBusinessToday, isWeekendIso, parseIsoDateLocal } from "../lib/business-date";
import { isDuplicateScan } from "../lib/scanDedup";
import { mealTabTransition, enterMotion, confirmMotion, CONFIRM_HOLD_MS } from "../lib/motion";
import { usePolledQuery } from "../hooks/use-polled-query";

const MEALS = [
  { key: "breakfast", label: "Breakfast", icon: Coffee },
  { key: "lunch", label: "Lunch", icon: UtensilsCrossed },
  { key: "snacks", label: "Snacks", icon: Cookie },
];

const COLLECT_PATH = "/collect";
const COLLECT_URL = `${window.location.origin}${COLLECT_PATH}`;
const RECENT_SKELETON_COUNT = 4;
const RECENT_VISIBLE_CAP = 15;
const SEARCH_DEBOUNCE_MS = 220;

/** @typedef {"idle" | "confirmed" | "rejected" | "pending"} KioskState */

const readCssColor = (propertyName) => {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(propertyName).trim();
  return raw ? `hsl(${raw})` : "";
};

export default function CounterScan() {
  const preferReduced = useReducedMotion();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const { data: webauthnStatus } = useWebauthnStatus({ enabled: Boolean(user?.id) });
  const passkeysEnabled = Boolean(webauthnStatus?.enabled);
  const showKioskChrome = user?.role === "counter";
  const [meal, setMeal] = useState("lunch");
  const [result, setResult] = useState(null);
  const [kioskState, setKioskState] = useState(/** @type {KioskState} */ ("idle"));
  const [kioskMessage, setKioskMessage] = useState("");
  const [kioskName, setKioskName] = useState("");
  const [kioskDetail, setKioskDetail] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [businessDate, setBusinessDate] = useState("");
  const [busyAction, setBusyAction] = useState(null);
  const lastActionRef = useRef(null);
  const holdTimerRef = useRef(null);
  const searchSeqRef = useRef(0);
  const walkinsBlocked = businessDate ? isWeekendIso(businessDate) : false;

  const recentQueryKey = useMemo(() => ["counter-recent", meal], [meal]);
  const {
    data: recent = [],
    isLoading: recentLoading,
    dataUpdatedAt,
    refetch: refetchRecent,
  } = usePolledQuery({
    queryKey: recentQueryKey,
    queryFn: async () => {
      const { data } = await client.get(`/counter/recent?meal=${meal}&limit=30`);
      return Array.isArray(data) ? data : [];
    },
  });

  const asOf = format(new Date(dataUpdatedAt || Date.now()), "HH:mm");
  const visibleRecent = recent.slice(0, RECENT_VISIBLE_CAP);
  const confirmedCount = recent.filter((r) => !r._optimistic).length;
  const displayCount = recent.length;

  const qrColors = useMemo(() => ({
    bg: readCssColor("--qr-surface") || "#ffffff",
    fg: readCssColor("--primary") || "#003763",
  }), []);

  const computeQrBoxPx = () => {
    if (typeof window === "undefined") return 280;
    return Math.min(360, Math.round(window.innerWidth * 0.72));
  };
  const [qrBoxPx, setQrBoxPx] = useState(computeQrBoxPx);

  useEffect(() => {
    const handleResize = () => setQrBoxPx(computeQrBoxPx());
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, []);

  const runSearch = useMemo(
    () =>
      debounce(async (value) => {
        if (value.length < 2) {
          setCandidates([]);
          return;
        }
        const seq = (searchSeqRef.current += 1);
        try {
          const { data } = await client.get(`/counter/lookup?q=${encodeURIComponent(value)}`);
          if (seq === searchSeqRef.current) setCandidates(Array.isArray(data) ? data : []);
        } catch {
          if (seq === searchSeqRef.current) setCandidates([]);
        }
      }, SEARCH_DEBOUNCE_MS),
    [],
  );

  useEffect(() => {
    fetchBusinessToday().then(setBusinessDate).catch(() => setBusinessDate(""));
  }, []);

  useEffect(() => () => {
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    runSearch.cancel();
  }, [runSearch]);

  const searchEmp = (value) => {
    setQ(value);
    if (value.length < 2) {
      searchSeqRef.current += 1;
      runSearch.cancel();
      setCandidates([]);
      return;
    }
    runSearch(value);
  };

  const showKioskSignal = (state, name, message, detail = "", { sticky = false } = {}) => {
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    setKioskState(state);
    setKioskName(name || "");
    setKioskMessage(message || "");
    setKioskDetail(detail);
    if (sticky || state === "pending") return;
    const hold = preferReduced ? 800 : CONFIRM_HOLD_MS;
    holdTimerRef.current = window.setTimeout(() => {
      setKioskState("idle");
      setKioskName("");
      setKioskMessage("");
      setKioskDetail("");
    }, hold);
  };

  const handleResult = (data) => {
    setResult(data);
    if (data.status === "ok") {
      toast.success(data.message);
      showKioskSignal("confirmed", data.employee?.name, "Collected", data.employee?.employee_code || "");
      if (data.employee) {
        const optimistic = {
          id: `opt-${data.employee.id}-${Date.now()}`,
          name: data.employee.name,
          employee_code: data.employee.employee_code,
          department: data.employee.department,
          is_walk_in: Boolean(data.is_walk_in),
          scanned_at: new Date().toISOString(),
          _optimistic: true,
        };
        queryClient.setQueryData(recentQueryKey, (prev) => {
          const list = Array.isArray(prev) ? prev : [];
          return [optimistic, ...list.filter((r) => r.employee_code !== optimistic.employee_code)];
        });
      }
      refetchRecent();
    } else if (data.status === "duplicate") {
      toast.error(data.message);
      const prior = data.scanned_at
        ? `Already collected at ${format(parseISO(data.scanned_at), "HH:mm")}`
        : data.message;
      showKioskSignal("rejected", data.employee?.name || "Already collected", "Duplicate", prior);
    } else if (data.status === "walkin_required") {
      toast("Walk-in required", { description: data.employee?.name });
      showKioskSignal(
        "pending",
        data.employee?.name || "",
        "Walk-in needed",
        data.employee?.employee_code || data.message || "",
      );
    } else if (data.status === "walkin_blocked") {
      toast.error(data.message);
      showKioskSignal("rejected", data.employee?.name || "", "Blocked", data.message);
    } else {
      toast.error(data.message);
      showKioskSignal("rejected", data.employee?.name || "", "Error", data.message);
    }
  };

  const doWalkin = async () => {
    if (!result?.employee || busyAction || !businessDate) return;
    const token = `walkin:${result.employee.id}:${meal}:${businessDate}`;
    const now = Date.now();
    if (isDuplicateScan(lastActionRef.current, token, now)) return;
    lastActionRef.current = { token, ts: now };
    setBusyAction("walkin");
    showKioskSignal("pending", result.employee.name, "Collecting…", result.employee.employee_code || "");
    try {
      const { data } = await client.post("/counter/walkin", { employee_id: result.employee.id, meal, date: businessDate });
      handleResult(data);
    } catch {
      toast.error("Failed to add walk-in");
      showKioskSignal("rejected", result.employee.name, "Error", "Failed to add walk-in");
    } finally {
      setBusyAction(null);
    }
  };

  const manualCheckIn = async (emp) => {
    if (busyAction) return;
    const token = `manual:${emp.id}:${meal}`;
    const now = Date.now();
    if (isDuplicateScan(lastActionRef.current, token, now)) return;
    lastActionRef.current = { token, ts: now };
    setBusyAction(emp.id);
    setSearchOpen(false);
    showKioskSignal("pending", emp.name, "Checking in…", emp.employee_code || "");
    try {
      const { data } = await client.post("/counter/manual", { employee_id: emp.id, meal });
      handleResult(data);
    } catch {
      toast.error("Check-in failed");
      showKioskSignal("rejected", emp.name, "Error", "Check-in failed");
    } finally {
      setBusyAction(null);
    }
  };

  const dateLabel = businessDate
    ? format(parseIsoDateLocal(businessDate), "EEE, d MMM")
    : format(new Date(), "EEE, d MMM");

  const mealMotion = preferReduced ? { type: false } : mealTabTransition;
  const enter = preferReduced
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : enterMotion;
  const confirm = preferReduced
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : confirmMotion;

  const planeClass =
    kioskState === "confirmed"
      ? "kiosk-signal-ok"
      : kioskState === "rejected"
        ? "kiosk-signal-stop"
        : kioskState === "pending"
          ? "kiosk-signal-pending"
          : "kiosk-qr-plane";

  return (
    <div className="flex-1 min-h-dvh bg-background flex flex-col" data-testid="counter-scan-page">
      <div className={`sticky top-0 z-10 text-primary-foreground meal-chrome-${meal}`}>
        <div className="px-4 py-3 flex flex-wrap justify-between gap-3 items-center">
          <div className="min-w-0">
            <h1 className="font-semibold tracking-tight">Counter</h1>
            <div className="text-xs text-primary-foreground/85">
              {dateLabel} · {walkinsBlocked ? "Weekend: admin must mark Coming in first" : "Weekday: walk-ins = plates only"}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-label text-primary-foreground/70">Served</div>
              <div className="text-display-metric text-primary-foreground leading-none">{displayCount}</div>
            </div>
            {showKioskChrome && (
              <div className="flex items-center gap-1.5">
                {passkeysEnabled && (
                  <Button
                    size="sm"
                    variant="secondary"
                    asChild
                    className="min-h-11 min-w-11"
                    data-testid="counter-passkeys-button"
                  >
                    <NavLink to="/me/security" aria-label="Passkeys settings">
                      <Fingerprint size={16} />
                    </NavLink>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  onClick={logout}
                  data-testid="counter-logout-button"
                  aria-label="Log out"
                >
                  <LogOut size={16} className="sm:mr-1.5" />
                  <span className="hidden sm:inline">Logout</span>
                </Button>
              </div>
            )}
          </div>
        </div>
        <div className="flex border-t border-primary-foreground/15" role="tablist" aria-label="Meal lane">
          {MEALS.map((m) => {
            const isActive = meal === m.key;
            return (
              <motion.button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setMeal(m.key)}
                data-testid={`counter-meal-${m.key}`}
                className={`relative flex-1 min-h-14 lg:min-h-16 flex items-center justify-center gap-1.5 text-base font-semibold transition-colors ${
                  isActive ? "text-white" : "text-primary-foreground/90 hover:text-primary-foreground"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="meal-lane"
                    className={`absolute inset-0 meal-accent-${m.key}`}
                    transition={mealMotion}
                  />
                )}
                <m.icon size={18} className="relative z-10" aria-hidden />
                <span className="relative z-10">{m.label}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0">
        <section
          className={`${planeClass} px-4 py-8 lg:py-12 flex flex-col items-center justify-center gap-4 min-h-[42dvh] lg:min-h-0 lg:border-r border-border`}
          data-testid="counter-collect-qr-card"
          aria-label="Collect station"
          aria-live="assertive"
          role="status"
        >
          <AnimatePresence mode="wait">
            {kioskState === "idle" ? (
              <motion.div
                key="idle"
                {...confirm}
                className="flex flex-col items-center gap-4 w-full max-w-md"
              >
                <div className="text-center">
                  <div className="font-display text-2xl font-semibold">Scan to collect</div>
                  <p className="text-sm text-primary-foreground/85 mt-1">
                    Employee phone → Scan → Collect
                  </p>
                </div>
                <div
                  className="bg-[hsl(var(--qr-surface))] p-5 aspect-square flex items-center justify-center rounded-[var(--radius)]"
                  style={{ width: qrBoxPx }}
                  aria-label={`QR code for ${COLLECT_URL}`}
                >
                  <QRCode
                    value={COLLECT_URL}
                    size={Math.max(120, qrBoxPx - 40)}
                    level="M"
                    bgColor={qrColors.bg}
                    fgColor={qrColors.fg}
                  />
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={kioskState}
                {...confirm}
                className="flex flex-col items-center justify-center gap-3 text-center px-4 max-w-lg"
                data-testid={`counter-kiosk-${kioskState}`}
              >
                {kioskState === "confirmed" && <CheckCircle2 size={72} className="shrink-0" aria-hidden />}
                {kioskState === "rejected" && <XCircle size={72} className="shrink-0" aria-hidden />}
                {kioskState === "pending" && <UserPlus size={72} className="shrink-0" aria-hidden />}
                <div className="text-label opacity-80">{kioskMessage}</div>
                <div className="text-display-kiosk break-words max-w-full">{kioskName || "—"}</div>
                {kioskDetail && (
                  <div className="text-base font-mono opacity-90 max-w-sm">{kioskDetail}</div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        <div className="px-4 py-4 lg:py-6 space-y-4 bg-card flex flex-col min-h-0">
          <div className="flex items-end justify-between gap-3 lg:hidden">
            <div>
              <div className="text-label text-muted-foreground">Served</div>
              <div className="text-display-metric text-primary leading-none">{displayCount}</div>
            </div>
            <div className="text-xs text-muted-foreground font-mono">as of {asOf}</div>
          </div>

          <Button
            variant="outline"
            className="w-full min-h-14 text-base"
            onClick={() => setSearchOpen(true)}
            data-testid="counter-scanner-manual-search-button"
          >
            <Search size={18} className="mr-2" /> Manual check-in / walk-in
          </Button>

          <AnimatePresence>
            {result && result.employee && (result.status === "walkin_required" || result.status === "walkin_blocked") && (
              <motion.div
                {...enter}
                className={`border p-4 space-y-3 ${
                  result.status === "walkin_blocked"
                    ? "signal-banner signal-banner-destructive"
                    : "signal-banner signal-banner-exception"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {result.status === "walkin_blocked" ? (
                      <XCircle className="text-destructive shrink-0 mt-0.5" size={20} />
                    ) : (
                      <UserPlus className="text-primary shrink-0 mt-0.5" size={20} />
                    )}
                    <div>
                      <div className="font-medium text-sm">{result.message}</div>
                      <div className="text-sm mt-1">{result.employee.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">{result.employee.employee_code}</div>
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0 capitalize">{meal}</Badge>
                </div>
                {result.status === "walkin_required" && !walkinsBlocked && (
                  <Button className="w-full min-h-14" onClick={doWalkin} disabled={!!busyAction} data-testid="counter-confirm-walkin">
                    {busyAction === "walkin" ? <Loader2 size={16} className="mr-2 animate-spin" /> : <UserPlus size={16} className="mr-2" />}
                    Add walk-in & collect (plates only)
                  </Button>
                )}
                {result.status === "walkin_blocked" && (
                  <div className="text-xs text-muted-foreground">
                    Walk-ins aren’t allowed on weekends. Ask an admin to mark Coming in (late provision), then collect normally.
                  </div>
                )}
                {result.status === "walkin_required" && walkinsBlocked && (
                  <div className="text-xs text-destructive font-medium">Walk-ins are not allowed on Saturday or Sunday. Admin must mark Coming in first.</div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h2 className="text-sm font-medium">Recently collected</h2>
                <div className="text-xs text-muted-foreground font-mono hidden lg:block">as of {asOf} · {confirmedCount} confirmed</div>
              </div>
              <Button size="sm" variant="ghost" className="min-h-11 min-w-11" onClick={() => refetchRecent()} aria-label="Refresh recently collected" data-testid="counter-recent-refresh">
                <RefreshCw size={16} />
              </Button>
            </div>
            <div className="space-y-0 divide-y border-y border-border min-h-[12rem] overflow-auto flex-1" aria-live="polite">
              {recentLoading && recent.length === 0 && (
                Array.from({ length: RECENT_SKELETON_COUNT }).map((_, i) => (
                  <div key={`sk-${i}`} className="flex items-center gap-3 py-3 animate-pulse" aria-hidden>
                    <div className="size-5 rounded-[var(--radius)] bg-muted" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/5 rounded-[var(--radius)] bg-muted" />
                      <div className="h-2.5 w-1/3 rounded-[var(--radius)] bg-muted" />
                    </div>
                    <div className="h-2.5 w-8 rounded-[var(--radius)] bg-muted" />
                  </div>
                ))
              )}
              <AnimatePresence initial={false}>
                {visibleRecent.map((r) => (
                  <motion.div
                    key={r.id}
                    layout={false}
                    {...enter}
                    className={`flex items-center justify-between py-3 px-1 ${r._optimistic ? "bg-muted/80" : ""}`}
                    data-testid={`counter-recent-${r.employee_code}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CheckCircle2 size={18} className={`shrink-0 ${r._optimistic ? "text-muted-foreground" : "text-success"}`} />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{r.name}</div>
                        <div className="text-xs text-muted-foreground font-mono truncate">
                          {r.employee_code}{r.department ? ` · ${r.department}` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {r.is_walk_in && (
                        <Badge variant="exception">Walk-in</Badge>
                      )}
                      <span className="text-xs text-muted-foreground font-mono tabular-nums">
                        {r.scanned_at ? format(parseISO(r.scanned_at), "HH:mm") : ""}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              {!recentLoading && recent.length === 0 && (
                <div className="py-10 text-center text-muted-foreground text-sm">No collections yet for {meal}.</div>
              )}
            </div>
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
            <div className="max-h-72 overflow-auto divide-y">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={!!busyAction}
                  onClick={() => manualCheckIn(c)}
                  className="w-full text-left py-3 min-h-14 hover:bg-muted disabled:opacity-50"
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
