# Daily In/Out Headcount + Static Counter QR — Design

**What you asked for, confirmed:**
1. One daily "I'm in office today" declaration (reception or web/app) replaces separate per-meal breakfast/lunch/snacks registration. The resulting headcount is the same number for all three meals that day.
2. One stable, static QR code at the food counter (not per-employee, not rotating) for food collection.
3. The employee's own phone scans the static QR, while logged into their own account, to confirm collection — identity comes from their login, not the QR.
4. The daily headcount must be locked in before a cutoff time so the kitchen can order/prepare.

This document lays out the model, the endpoints, and the one open safeguard question (proxy-collection) before any code changes.

---

## 1. What actually collapses vs. what stays

**Collapses to one decision per day:**
- `POST /api/meals/{d}/{meal}/register` × 3 meals → **one** `POST /api/attendance/{d}` (in) / `DELETE /api/attendance/{d}` (out)
- `bulk_register` (per-meal, per-day-range) → a plain date-range in/out declaration, no meal loop
- `DayStatus`/`MealStatusForDay` per-meal cards on `EmployeeToday.jsx` → a single "Today: In office" toggle
- `admin_counts`'s three separate `reg_count` queries → one `attendance_count` query, reused for all three meal rows in the dashboard

**Stays exactly as-is (this is the part worth noticing — it's most of the app):**
- Holidays, meal cutoff *times* (still useful — kitchen still needs "breakfast headcount locked by 08:00, lunch by 10:30" even though the *count* is now the same input) — see §4
- `checkins_col`, `_do_checkin`, reconciliation, no-show reports, PDF/Excel exports — **unchanged**. Collection tracking (who actually showed up and took a tray) is a separate concern from attendance declaration, and today's check-in machinery already does exactly that job correctly.
- Admin employee management, audit log, email/push notifications — unaffected.
- Walk-in logic — still needed. Someone can be "in office" (declared) but a walk-in is now specifically: *not declared, shows up anyway*. The Saturday/holiday walk-in rules carry over unchanged.

This is a genuinely smaller change than it might feel like — it's concentrated in the registration model and the counter's identification step; reporting, reconciliation, and admin tooling don't need to move.

---

## 2. New data model

Replace per-meal `registrations` semantics with a single daily attendance record:

```
attendance_col: { id, employee_id, date, status: "in" | "out", declared_at, source: "web" | "reception" }
```

- Unique index on `(employee_id, date)` — exactly one attendance row per employee per day (simpler than today's per-meal uniqueness, since there's only one dimension now instead of `(employee, date, meal)`).
- `source` distinguishes self-service web declarations from reception-entered ones (reception needs a small admin/counter-role screen to mark someone "in" on behalf of a walk-up visitor or someone without app access — see §5).
- Default assumption if nothing is declared: **not counted** (safer default for kitchen ordering than assuming everyone's in). Whether that's right depends on your org's rhythm — if most people come in most days, you may want a default-in with an explicit opt-out instead. Worth deciding explicitly (see open questions).

`MEALS` stays as a list of `{key, name, cutoff_time}` — cutoffs are still per-meal (breakfast still locks earlier than snacks), but now they gate a single shared attendance number rather than three independent registration pools. **Earliest cutoff among the three effectively becomes the real deadline** for the day's declaration, since after breakfast's cutoff passes, an employee can still be counted for lunch/snacks in principle — worth deciding whether you want one single cutoff for the whole declaration (simplest) or still let someone declare "in" after breakfast's cutoff for the later meals only (adds back some of the per-meal complexity you're trying to remove). See open question in §6.

---

## 3. Counter collection flow (static QR + employee's phone)

**The static QR** is not a secret — no signing, no expiry, no per-employee data. It's effectively a fixed deep link: `https://app/counter/collect?meal=lunch` (or a meal selector shown after scan, if one QR covers all three meals rather than one per meal-station). Printed once, laminated, never regenerated unless the URL scheme changes.

**Flow:**
1. Employee walks up to the counter, opens their phone (already logged in), scans the static QR.
2. App resolves `meal` from the QR (or the current time-of-day if there's one QR for all meals) and shows: *"Confirm you're collecting {meal}"* with a big single button.
3. Employee taps confirm → `POST /api/counter/self-collect` (employee-authenticated, not counter-role) → runs the **existing** `_do_checkin` logic: checks `attendance_col` for today (replaces today's `regs_col` lookup), checks for duplicate check-in, allows walk-in if not declared (with the Saturday/holiday block already in place), writes to `checkins_col`.
4. Counter staff see a live confirmation on a shared screen (nice-to-have, not required) — mostly useful so staff can visually match "yes, that's the person who just tapped" for large events, but not required for the check-in to be valid.

**The proxy-collection safeguard — same tension as before, now smaller in scope.** Since attendance was already declared earlier (not decided at the counter), the risk here is narrower than the full self-service flip: it's not "did they attend today," it's "did they personally collect their tray, or did a friend tap confirm for them so two trays go to one person and someone else's meal gets consumed under their name." Given your earlier answer that proxy actions must be prevented, I'd still recommend one lightweight safeguard rather than none:

- **Cheapest effective option:** counter staff keep a physical eyes-on-tray-handout role regardless (they're handing out food either way) — add a small "recently collected" list visible on a counter-side tablet so if the same name confirms twice in a short window, staff notice and can intervene. This costs nothing beyond a read-only screen and reuses the duplicate-checkin detection that already exists (`status: "duplicate"` in `_do_checkin`, [server.py:761-767](backend/server.py#L761-L767)) — it already blocks a true double-collect at the data layer; the visible list is just for staff awareness of near-misses, not a new backend rule.
- **If a harder guarantee is needed later:** add the same staff-confirms-final-tap step from the earlier hybrid analysis. That's strictly more friction, so I'd only add it if the lightweight version proves insufficient in practice.

---

## 4. What the kitchen actually sees (the point of the whole feature)

Admin dashboard's per-meal cards ([server.py `admin_counts`](backend/server.py)) become:

```
{
  date, total_active_employees, attendance_count,   // one number, was three
  per_meal: [
    { meal: "breakfast", cutoff_time, checked_in_count, walkin_count, no_show_count },
    { meal: "lunch", cutoff_time, checked_in_count, walkin_count, no_show_count },
    { meal: "snacks", cutoff_time, checked_in_count, walkin_count, no_show_count },
  ]
}
```

`attendance_count` is computed once and is the number the kitchen orders against for all three meals (adjusted by whatever no-show/walk-in pattern actually emerges from `checked_in_count` per meal — those still vary meal to meal in practice, e.g., someone declared "in" but skips breakfast, which is exactly why check-in/reconciliation tracking per meal remains valuable even though the *declaration* is unified).

---

## 5. Reception's role

You mentioned reception as an input channel alongside web/app. Two shapes this could take:
- **Reception marks attendance on someone's behalf** — a lightweight screen (reachable by the `counter` or a new `reception` role) with a search-and-tap-"mark in" flow, writing to the same `attendance_col` with `source: "reception"`. Useful for visitors, contractors, or employees who don't have the app.
- **Reception is just a physical location where a shared kiosk runs the same web app** — no new backend logic, just a device sitting at the front desk running the normal employee self-declare flow, possibly under a shared "reception kiosk" login that then requires selecting your name from a list (since it's not your personal phone). This needs a lightweight "who are you" step similar to counter identification, and has the same proxy-declaration consideration (anyone at the kiosk could mark someone else "in").

Worth clarifying which of these two you mean before building it — they're different amounts of work and different trust models.

---

## 6. Open questions before implementation

1. **Cutoff shape:** one single cutoff for the whole day's attendance declaration, or does it still need to vary (e.g., can someone declare in after breakfast's cutoff but still count for lunch/snacks)?
2. **Default when nothing is declared:** not-counted (safer for kitchen ordering, requires everyone to actively opt in daily) vs. default-in with opt-out (less daily friction if most people come in most days)?
3. **Reception mechanics:** kiosk-with-name-search, or a staffed screen where reception marks people in on their behalf?
4. **Does "in office" ever need to be partial-day** (e.g., in for lunch and snacks but not breakfast because they arrive late) — you said the headcount is uniform across all three meals, so I'm assuming no, but flagging it since it's the one place today's per-meal flexibility would be lost.
5. **Historical/reporting impact:** `EmployeeHistory.jsx` and the reconciliation reports currently show per-meal registration history — do you want that view simplified to "attended: yes/no" per day, or kept per-meal via the check-in data (which still varies per meal even if declaration doesn't)?

Once these are settled I can move to implementation — this is a moderate-sized change (new collection, ~4-5 endpoint changes, registration UI simplification on `EmployeeToday.jsx`, counter page rework) but well-contained, since reporting/reconciliation/admin tooling underneath is unaffected.
