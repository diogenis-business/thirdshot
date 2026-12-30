# ThirdShot — Prep Wizard Plan (Tournaments)

Renamed: the user-facing name is now "Event Planner" (30 December 2026). Code names (`PrepWizard`, `/prep` routes) and this file name stay the same. The rename was checked live in a real browser on the live site on 30 December 2026 (Overview button, Schedule button, console link, page title, step rail label, timeline back link, PDF header and footer). Limit of that check: the UAT club has 0 courts, so the timeline and PDF showed the empty state and only one PDF page was seen. A second live check on 30 December 2026 used a temporary unpublished club with 16 courts and a draft test event (removed after): the downloaded PDF had 2 pages; page 1 had the header "THIRDSHOT · EVENT PLANNER · TIMELINE", Court 01–15 rows and the footer with "Page 1 of 2"; page 2 had "TIMELINE (CONTINUED)" (no full header line), the Court 16 row, the legend, the Start times table and the same footer with "Page 2 of 2". Details in `docs/DUPR_COMPLIANCE.md` section 6.

Status: Phase 1 built (28 December 2026): wizard shell, steps 1–6 and 11, Overview and Schedule links, tests. Phase 2 built (28 December 2026): migration `20261228020000_prep_wizard_times` adds `Tournament.dayStart`, `Division.startTime`, `Division.matchMinutes`; steps 7–10 (Simulator, Timeline, Player Conflicts, Start Times) work; tests in `tests/prep-sim.test.ts`. Phase 3 built (28 December 2026): Timeline has Export PDF (`/manage/tournaments/[id]/prep/timeline-pdf`) and Open Full-Page Timeline (`/manage/tournaments/[id]/prep/timeline`); step 12 Notify Participants sends in-app notices with each division's planned start time. Email copies added (28 December 2026): each notice also goes by email through Resend when the player has an email address; players with no email address get the in-app notice only. The result shows sent, failed and skipped counts. Without `RESEND_API_KEY`, email is off and the in-app notices still go out. SMS is not built. Tests in `tests/prep-timeline-pdf.test.ts`, `tests/prep-sim.test.ts` and `tests/prep-email.test.ts`.
Written: 28 December 2026.

Reference: one screenshot of CourtCut's Prep Wizard, step 8 (Timeline). The inside
of the other 11 steps was not seen. Step names and contents below are inferred from
the step list, the Timeline screen and the ThirdShot data model.

---

## 1. What CourtCut shows (from the screenshot)

- A **step-by-step flow**, not one page. 12 steps in a left rail: Welcome, Unpaid
  Balances, Incomplete Teams, Rating Check, Age Check, Field Size, Simulator,
  Timeline, Player Conflicts, Start Times, Max Teams, Notify Participants.
  Each step has Back / Next; Exit is top right.
- **Timeline** (step 8): a grid with court rows on the left and time across the
  top. Matches show as colored blocks by division (for example "RR1,
  9:00 AM–9:25 AM, Mixed Doubles 3.5–4.0"). Toolbar: day picker, Export PDF,
  Open Full-Page Timeline. Header line: "day starts 8:00 AM · 4 courts · 27 matches".
  Footnote: "Times are estimates and subject to change."
- Match blocks are **25 minutes** and touch each other (9:00–9:25, 9:25–9:50,
  9:50–10:15). No changeover gap is visible.
- **Start Times** (step 10): a table per event: Start, Est. End, Event, Registered
  Teams, Simulated Teams, Matches, Length. Example rows: 6 teams → 15 matches →
  2h 5m; 4 teams → 6 matches → 2h 30m; one event starts at 6:00 PM.
- Steps 1–7 and 9 show a check mark. "Simulated Teams" differs from "Registered
  Teams", so the simulator can test a different team count.
- Not visible: the other 11 steps, how match minutes are set, and whether they
  save anything to the schedule.

---

## 2. What ThirdShot has today

Fields that already exist (no schema change):

- `Division`: `teamSize`, `maxTeams`, `skillMin`/`skillMax`, `ageMin`/`ageMax`,
  `bestOf`, `format`, `category`, `gender`.
- `PlayerProfile`: `birthDate`, `duprDoubles`, `duprSingles`; `User`.
- Rating helpers: `teamAverageRating`, `disciplineRating`, `ratingRangeError`
  (`src/lib/ratings.ts`). Age helper: `ageOn(birthDate, on)` (`src/lib/waivers.ts`).
- Team roster: `Team` (ACTIVE / WITHDRAWN / DISQUALIFIED) + `TeamMember`
  (`rosterPlayers()` in `src/lib/roster.ts` skips `SUB`).
- Money: `TournamentRegistration.status` (PENDING_PAYMENT | CONFIRMED | WAITLISTED |
  CANCELLED) + `Payment.status` (PENDING | PAID | REFUNDED | FAILED | CANCELLED).
  There are no part payments, so "balance due" is the full entry fee or zero.
- Draw counts: `buildRoundRobinPlan`, `buildSingleEliminationPlan`,
  `buildDoubleEliminationPlan`, `buildPoolPlayPlans` in `src/lib/bracket-plans.ts`
  (pure functions used by `src/lib/draws.ts`).
- Time and courts: `Match.scheduledAt` (entered time stored as UTC, treated as
  UTC), `Match.courtId`, `Court.status` (ACTIVE | MAINTENANCE | CLOSED),
  `Tournament.startDate`/`endDate`.
- Notices: `Notification` table (in-app only). Email/SMS is backlog item 2.
- PDF: `pdfkit` + bundled Noto Sans SC font, already used by receipts.

Fields that do **not** exist:

- Minutes per match. `Division.bestOf` only says 1, 3 or 5 games.
- A day start time, and a planned start time per division.
- Email or SMS sending.

---

## 3. The 12 steps

"Now" = build with current data. "New field" = needs the small migration in
section 4 first.

| # | Step | What it does in ThirdShot | Data / rule | Needs |
| - | ---- | ------------------------- | ----------- | ----- |
| 1 | Welcome | Short summary: tournament day, divisions, active teams, courts, open issues count. No action. | Tournament, Division, Team, Court | Now |
| 2 | Unpaid Balances | Lists entries with a balance due: registration PENDING_PAYMENT, or latest payment PENDING/FAILED. Shows player, division, team, fee due. Link to Registrations `?status=PENDING_PAYMENT`. | Registration + Payment status; full fee, no part payments | Now |
| 3 | Incomplete Teams | Active teams whose roster is smaller than `Division.teamSize` (subs do not count). Shows who is missing. Link to Teams `?division=`. | `TeamMember`, `rosterPlayers()` | Now |
| 4 | Rating Check | Each active team's average rating vs `skillMin`/`skillMax` (doubles vs singles by category). Flags "out of range" and "rating missing". | Connected official DUPR rating (`DuprConnection`; demo fallback: `duprDoubles`/`duprSingles`), `teamAverageRating`, `ratingRangeError` | Now (official DUPR ratings from connected DUPR accounts; demo club ratings on the demo site only) |
| 5 | Age Check | Each player's age on `Tournament.startDate` vs the division's `ageMin`/`ageMax`. Flags "too young", "too old", "birth date missing". | `PlayerProfile.birthDate`, `ageOn()` | Now |
| 6 | Field Size | Per division: active teams vs `maxTeams`, and the minimum the format needs (2 for any draw; pool play needs more; byes noted). Flags full or too small. | `Division.maxTeams`, `format`, active teams | Now |
| 7 | Simulator | Inputs: teams per division (default = registered; editable to test another count), courts ticked from active club courts, minutes per match, start time, day. Output: number of matches per division and the slot plan. Nothing is written to the draw. | Match counts from `bracket-plans`; slot plan in pure code | New fields: `matchMinutes`, `startTime`, `dayStart` |
| 8 | Timeline | Grid of court × time for one day, blocks colored by division, "day starts H:MM · N courts · M matches", day picker for multi-day events, Export PDF, Open Full Page. Densities follow CourtCut: compact blocks, time ruler, court match counts. | Output of step 7 | New fields (same as 7) |
| 9 | Player Conflicts | Two kinds: (a) a player in two places at the same time (same slot, or overlapping existing scheduled matches), (b) back-to-back matches with no rest slot. Checks all club events on the same day. | `TeamMember.userId`, slots from step 7 and/or `Match.scheduledAt` | Now for logic; uses step 7 output |
| 10 | Start Times | Table per division: Start, Est. End, Registered Teams, Simulated Teams, Matches, Length. Note "Times are estimates and subject to change." | Output of step 7 | New fields (same as 7) |
| 11 | Max Teams | Edit `Division.maxTeams` per division; shows active entries. Reuses existing rule: cannot be lower than current active entries. | `Division.maxTeams` (already editable on Divisions page) | Now |
| 12 | Notify Participants | Sends the planned start time per division to players in that division. In-app notice now. Email/SMS waits for backlog item 2. | `Notification` | In-app: now (needs start times saved). Email/SMS: later |

Summary: **steps 1–6 and 11 build now** with current data. **Steps 7, 8 and 10 need
three new fields.** **Step 9 builds now** but shows real values only after the
simulator exists. **Step 12** works in-app now and by email only after item 2.

---

## 4. New fields (Phase 2, one small migration)

All nullable, no data loss. Run the migration through the direct database URL,
not the pooler.

| Model.field | Type | Rule when null |
| ----------- | ---- | -------------- |
| `Tournament.dayStart` | `String?` ("HH:MM") | Day starts at 08:00. |
| `Division.startTime` | `String?` ("HH:MM") | Division starts at the day start. |
| `Division.matchMinutes` | `Int?` | 25 for best of 1, 40 for best of 3, 55 for best of 5. |

Notes:

- No changeover field in v1. The screenshot shows blocks that touch; use 0.
  Add `changeoverMinutes` later if organizers ask.
- Court ticks, the day picked and the simulated team counts are not saved. They
  live in the wizard's form state and URL for v1.
- Match minutes follow the same clock rule as `scheduledAt`: the entered wall
  time is treated as UTC, so estimates and saved times line up.

---

## 5. Screen and files

- One route: `/manage/tournaments/[id]/prep?step=N`. Guard with
  `requireTournamentManager`. Focused wizard layout: step rail on the left,
  step panel on the right, Exit top right, Back / Next at the bottom. No
  `TournamentTabs` bar inside the wizard.
- Entry points: an "Event Planner" button in the Overview "Run the event" box, and
  a smaller link on the Schedule page.
- Fix links go to the existing pages: Teams `?division=`, Registrations
  `?status=PENDING_PAYMENT`, Divisions.
- Proposed files:
  - `src/lib/prep.ts` — pure check functions and the slot simulator (no database
    calls, so tests stay fast).
  - `src/lib/prep-data.ts` — loads the tournament, divisions, teams, members,
    ratings, birth dates, registrations, payments, matches, courts.
  - `src/app/(manage)/manage/tournaments/[id]/prep/page.tsx` — loads data, reads
    `?step=`, renders the current step.
  - `src/components/app/PrepWizard.tsx`, `PrepTimeline.tsx`, `PrepChecks.tsx`.
  - `src/app/actions/manage-prep.ts` — save day start, division start time and
    match minutes, save max teams, send notices.
  - `src/lib/prep-timeline-pdf.ts` — Export PDF with the existing pdfkit setup.
  - `tests/prep.test.ts` — checks, slot plan, start/end estimates, conflicts.

---

## 6. Phases

**Phase 1 — Checks (no schema change).** Wizard shell and steps 1–6 and 11:
Welcome, Unpaid Balances, Incomplete Teams, Rating Check, Age Check, Field Size,
Max Teams, with links to fix pages. Overview and Schedule entry links. Tests.
Commit and push to `main`.

**Phase 2 — Simulator and times (one migration). Done (28 December 2026).**
Added the three nullable fields through the direct (non-pooled) database URL.
Simulator: saves day start, division start time and minutes per match
(`savePrepTimesAction`); simulates a day from URL choices (day, ticked courts,
teams per division), nothing is saved to the draw. Output: matches per
division and the slot plan (code, court, start, end, teams).
Timeline: court rows x time, coloured blocks per division, header "Day starts
H:MM · N courts · M matches", day picker, footnote "Times are estimates and
subject to change." Player Conflicts: overlap and back-to-back checks over the
simulated slots and every tournament or league match already scheduled at the
club that day. Start Times: Start, Est. end, Division, Registered teams,
Simulated teams, Matches, Length. Simulator choices (day, courts, teams per
division) travel in the URL and on the Back/Next links.
Files: `src/lib/prep-sim.ts` (pure: clock helpers, simulator, conflicts, URL
parsing), `src/components/app/PrepSchedulePanels.tsx`, test
`tests/prep-sim.test.ts`. Round-robin and pool-play matches list real teams;
knockout rounds after round 1 show TBD and are skipped by the conflict check.
Tests for the simulator (round robin, single elimination, double elimination,
pool play; shared courts; rest rule).

**Phase 3 — Output. Done (28 December 2026).**
Timeline toolbar: Export PDF downloads a landscape PDF of the day (court grid
with coloured blocks, legend, "Day starts H:MM · N courts · M matches", the
Start times table and "Times are estimates and subject to change.", page
numbers; long days split over pages). Open Full-Page Timeline opens the same
grid without the step rail, with a day picker and a link back to the wizard.
Both carry the simulator choices from the link. Notify Participants (step 12)
lists each division's planned start and the players to notify, then sends one
in-app `Notification` per player per division (`type: SCHEDULE`, link to the
public tournament page, body "<Division> starts at <time> on <day>. Times are
estimates and subject to change."). Players are the roster players of teams in
the event plus confirmed and pending-payment entry holders. A player in two
divisions gets one notice for each. Email copies: each notice is also emailed
through Resend (`src/lib/email.ts`, batch API, 50 per request) to the player's
address. Players with no valid email address are counted as skipped. The in-app
notice is always written first. The result message shows the sent, failed and
skipped counts. Needs `RESEND_API_KEY` and optionally `EMAIL_FROM` (a verified
Resend domain); without the key, email is off and the in-app notices still go
out. No SMS.
Files: `src/lib/prep-timeline-pdf.ts`, `src/app/(manage)/manage/tournaments/[id]/prep/timeline-pdf/route.ts`,
`src/app/(manage)/manage/tournaments/[id]/prep/timeline/page.tsx`, `NotifyPanel`
in `src/components/app/PrepSchedulePanels.tsx`, `notifyPrepStartTimesAction` in
`src/app/actions/manage-prep.ts`, `startTimeEmails` in `src/lib/prep-sim.ts`,
`src/lib/email.ts`, tests `tests/prep-timeline-pdf.test.ts` and
`tests/prep-email.test.ts`.

---

## 7. Defaults I propose (say if you want them changed)

- Tournaments only in v1. Leagues use sessions and get their own screen later.
- Simulation goes in round order: each match takes the earliest free court once
  both teams are free; a team does not play twice in the same slot.
- Estimate start and finish per division, like the screenshot's Start Times table.
- Player Conflicts look across all club events on the same day, not only this one.
- Waivers stay out: they are not a step in CourtCut's list.
- Age Check uses the tournament's first day (`startDate`).
