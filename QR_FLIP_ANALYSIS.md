# QR Flip: Counter-Scans-Badge → Employee-Scans-Station — Analysis

**Question:** Instead of the counter operator scanning each employee's personal QR code, post one QR code at the counter and have employees scan it with their own phone (web/app) to check themselves in. What are the options, and what do we lose/gain?

**Constraint locked in:** proxy/buddy check-in (someone else scans on your behalf while you're not there) must be prevented — the headcount feeds kitchen ordering and the reconciliation/audit reports, so "checked in" has to mean "physically present," not "someone tapped a button."

---

## 1. Why this isn't a simple UI swap

The current design has one specific property: **the device that reads the QR is the trusted party**, and it's a device you control (the counter operator's phone/tablet, logged in as `counter` or `admin` — see [server.py:797-808](backend/server.py#L797-L808), `require_roles("counter", "admin")`). The QR itself just carries a signed, short-lived claim of *who the employee is* ([security.py:77-89](backend/security.py#L77-L89)); it proves identity, nothing else. The counter device is what performs the write, and only counter staff can do that.

Flip the direction — post a static QR at the counter, employees scan with their own phones — and the trust boundary moves. The QR no longer needs to identify the employee (they already know who they are, they're logged into their own phone); it only needs to identify **where** they are (which counter/meal station). The device performing the check-in write is now the **employee's own, unmanaged phone**. That's the entire design problem in one sentence: you've traded a small number of controlled devices for hundreds of uncontrolled ones, and the app now has to answer "was this person actually standing at the counter?" using only signals from a device the employee fully controls.

This is exactly the same problem gym check-in apps, RFID cafeteria systems, and campus dining solve, and they all land on some combination of the mitigations below — none of them get it for free.

---

## 2. Options, ranked by how well they satisfy "no proxy check-in"

### Option A — Hybrid: employee scans, counter operator confirms (recommended)

**Flow:** Static QR at the counter encodes a station+meal identifier (e.g., `station:lunch-counter-1`). Employee opens the app, scans it (or the app auto-detects "you're near this station" — see geofencing below), which brings up **their own record** in a queue/pending state on a shared screen or the counter operator's device. The counter operator taps one confirm button per person as they physically hand over the tray — a single tap, not a search.

**Why this works:** The proxy-check-in problem disappears because a human with eyes is still the one who commits the check-in — exactly like today, except the operator no longer has to scan anything; they just see a name pop up and confirm. This keeps the current `_do_checkin` logic almost entirely intact (still gated by `require_roles("counter", "admin")`, [server.py:824](backend/server.py#L824)) — you're just adding a new entry point that stages a check-in request instead of a QR payload.

**What changes technically:**
- New endpoint, e.g. `POST /api/counter/queue` (employee-authenticated: `Depends(current_user)`, not `require_roles("counter")`) — employee submits `{meal, station_id}` after scanning the static station QR. Writes a `pending` row.
- Counter UI gets a live queue (poll or WebSocket) showing pending requests; operator taps to confirm, which calls the existing `_do_checkin` path.
- The static QR is *not* a secret — it can be a plain URL (`https://app/checkin?station=lunch-1`), no signing needed, can be printed and laminated, never expires. This is actually a nice simplification vs. today's rotating signed QR tokens.
- Unclaimed pending requests should auto-expire (say, 3–5 minutes) so the queue doesn't accumulate stale entries from people who scanned then wandered off.

**Trade-off:** Doesn't fully eliminate the counter operator — still needs a human tapping "confirm," so the counter station still needs staffing. But it removes the scanning bottleneck (no more "hold your phone still," no camera focus issues, no manual search fallback needed as often) and lets multiple employees queue up scans in parallel while the operator just confirms in order.

### Option B — Geofenced self-service (no counter operator needed)

**Flow:** Employee scans the static station QR (or just opens the app while in the cafeteria), and the app checks the phone's GPS/location against the counter's known coordinates before allowing check-in. If within range (say, 50m), the check-in commits immediately, no human confirmation needed.

**Why it's weaker than A:** Browser/app geolocation is real but spoofable — a rooted/jailbroken phone, a desktop dev-tools location override, or simply a friend physically standing at the counter and hitting "check in" on your behalf while you're not there (they don't need your phone, just your login) all defeat it. GPS accuracy indoors (most cafeterias) is also often poor — 20-50m of drift is common, which can either let people check in from outside the building or block legitimate check-ins from the far side of a large room. It also requires location permission, which not everyone grants, and iOS Safari's PWA location permissions are notoriously inconsistent.

**Where it's still useful:** As a *secondary* signal layered on top of Option A (e.g., flag pending check-ins whose reported location is implausible, for the operator to double-check) rather than as the sole gate.

### Option C — Pure self-service, no confirmation at all

**Flow:** Employee scans the static QR, taps "Check in," done — no counter operator step at all.

**Why it fails the locked-in constraint:** Nothing stops one employee from screenshotting/sharing the station QR in a group chat, or a colleague simply telling them "scan this for me too." There's no physical-presence signal whatsoever. This is the fastest option but reintroduces exactly the proxy-check-in problem you said must be prevented — I'd only recommend this if the "must prevent" answer changes, e.g. for a free/unlimited snack station where over-counting genuinely doesn't matter.

### Option D — Keep both flows side by side

Rather than replacing the current counter-scans-badge flow, add Option A as a **second lane** at busy meal times (e.g., breakfast/lunch rush) while keeping badge-scan available as a fallback for anyone without a working phone/app, poor connectivity, or a dead battery. This is realistically what most real deployments end up doing — a single mandatory flow is fragile against edge cases (forgotten phone, app not installed, employee is a contractor without an account).

---

## 3. Recommendation

**Option A (hybrid scan-then-confirm), with Option D as the operational fallback.** It's the only variant that fully satisfies "no proxy check-in" without asking employees to grant location permissions or trust unspoofable GPS, and it's a smaller, lower-risk change to the existing codebase than it might sound — most of the backend (`_do_checkin`, role gating, reconciliation, reports) stays exactly as-is; you're adding a staging step in front of it.

It also directly fixes the actual pain point in the current flow: `CounterScan.jsx`'s biggest real-world friction is the camera-scanning UX itself (focus hunting, lighting, holding steady — see the existing manual-search fallback at [CounterScan.jsx:94-108](frontend/src/pages/CounterScan.jsx#L94-L108), which exists precisely because scanning fails often enough to need one). Moving the *scanning* action onto the employee's own phone (which they hold naturally, at their own arm's length, own lighting) while keeping the *decision* with a human at the counter gets you the reliability win without the trust loss.

---

## 4. What this would take to build (rough shape, not a commitment)

**Backend:**
- New model `CheckinRequestIn { meal, station_id }` and a `checkin_requests` collection (state: `pending` → `confirmed`/`expired`)
- `POST /api/checkin/request` (employee-authenticated) — creates a pending row, returns immediately so the employee's phone shows "You're in the queue"
- `GET /api/counter/queue` (counter/admin-authenticated) — list of pending requests for the operator's screen, newest first
- `POST /api/counter/queue/{id}/confirm` — commits via the existing `_do_checkin`, same duplicate/walk-in logic already in place
- A TTL index or scheduled sweep to expire stale pending rows (mirrors the pattern already used for `reminders_sent_col`/`emails_col`)
- Station QR generation is trivial — no signing needed since it carries no sensitive claim, just a station id meaningful only in combination with the scanning employee's own auth token

**Frontend:**
- Employee side: a "Scan to check in" action (reuse the same `html5-qrcode` component already in `CounterScan.jsx`, just pointed at a different, unsigned payload) plus a waiting state
- Counter side: replace (or augment) the camera view in `CounterScan.jsx` with a live queue list + one-tap confirm per row — actually *simpler* UI than today's scanner view
- Real-time-ish queue updates: polling every few seconds is sufficient at cafeteria scale; a WebSocket is a nice-to-have, not a requirement

**Rough size:** comparable to the push-notification work just completed — a few new endpoints, one new collection, moderate frontend rework on the counter page, light addition on the employee side. Not a rewrite of the meal-registration/reconciliation core, which is unaffected.

---

## 5. Open questions before implementation

- Multiple simultaneous stations (breakfast counter vs. lunch counter physically separate)? If so, `station_id` needs to map to a specific meal, or the employee picks the meal after scanning — worth deciding which is less friction for your actual layout. ---- Only one counter

- Should the pending-queue screen show employee photos (if you ever add them) to help the operator visually match name-to-person, since they're no longer confirming via a scanned badge? -- no need

- Do you want the badge-scan flow (current) to stay available permanently as a fallback, or only during a transition period? --- no need..
