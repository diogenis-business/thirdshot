# ThirdShot — Match-Day Console Plan (Tournaments)

Status: Phase 1 built (28 December 2026): the Match day tab
(`/manage/tournaments/[id]/console`), the live court board with the court timer, the match
queue across divisions and pools, sending a ready match to an open court, and returning a
live match to the queue. Migration `20261228030000_match_started_at` adds
`Match.startedAt`. Tests in `tests/console.test.ts`.
Written: 28 December 2026. Backlog item 9 in `docs/PLAN.md`.

Reference: CourtCut's Match Day pages (Live Console, Match Queue, event dashboard and TV
display screenshots of 28 December 2026). CourtCut runs match day as a queue plus court
assignment: matches move to a court when one frees up; each live court shows elapsed time,
not a clock start time. The division start time appears on the TV display.

## 1. Goal

Give the tournament director one screen for match day: what is live on each court, which
match is next from any division or pool, and a timer per court. No fixed timetable is
written to matches; the Prep Wizard stays a plan.

## 2. Phase 1 — built

- Route `/manage/tournaments/[id]/console`, "Match day" tab after Schedule. Entry links on
  the Overview "Run the event" box and on the Schedule page.
- Live courts: every active club court. A court with a live match shows the division, pool
  or round, both teams with players, the elapsed court timer (ticks every 10 seconds,
  from `Match.startedAt`), "Enter final score" (opens the match page) and "Return to
  queue".
- Match queue: every scheduled match with both teams set, from every division and pool.
  Ready matches first, then by scheduled time (no time last), division order, round and
  match number. A match is "Waiting on players" when a player is in a live match.
- Send to court: a ready match has an open-court picker and "Send to court". The action
  sets the court, marks the match live, sets `startedAt` and moves a published tournament
  to In progress.
- Confirmation: both Send to court and Return to queue redirect back to the console with a
  short notice in the page link (`?notice=`), shown as a banner under the tabs. The notice
  stays on the page after the card moves and after a refresh, so the organiser sees the
  message and the new place of the match together.
- Court call notices: when a match is sent to a court, every roster player on both teams
  gets an in-app `MATCH` notice (title "You're on <Court> now", body with the event,
  division, pool/round, match number, both teams and the court, link `/my-matches`) and an
  email copy through Resend when it is set up. Players with no valid email address still
  get the in-app notice and are counted as skipped. The banner adds the player count and
  the email sent, failed and skipped counts (or says email is not set up). A notice
  failure never hides that the match is on court. When the console sends a notice, the
  console says it is live; returning a match to the queue sends no notice.
- Guards (pure `assignProblem`): court must be active and belong to the club; no live match
  on that court; no player still in a live match; both teams set; match still scheduled.
- Court timer safety: `startMatch` (match page Start button) sets `startedAt` when empty;
  reopening a match clears it. Existing live matches were backfilled from `updatedAt`.
- Tests: queue order, waiting-on-players, open courts, every assignment guard, elapsed
  time format and maths.

## 3. Later phases (not built)

- Phase 2 — automatic court assign for open courts, with a pause switch, plus a queue
  order the director can drag or move.
- Phase 3 — TV display, audio court calls, referee kiosk, player calls by email/SMS
  (backlog item 2).
- Phase 4 — same console for leagues and club events; club-wide court board across events
  on the same day.

## 4. Open choices

- The queue treats "player is still playing" across the whole tournament. Other events at
  the same club on the same day are not checked yet.
- Live matches without a court number (started from the match page) show on no court card;
  the match page can give them a court.
