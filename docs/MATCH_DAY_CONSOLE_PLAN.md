# ThirdShot — Match-Day Console Plan (Tournaments)

Status: Phase 1 built (28 December 2026): the Match day tab
(`/manage/tournaments/[id]/console`), the live court board with the court timer, the match
queue across divisions and pools, sending a ready match to an open court, and returning a
live match to the queue. Migration `20261228030000_match_started_at` adds
`Match.startedAt`. Phase 2 built (28 December 2026): auto-assign switch, queue order and
running auto-assign when a final score frees a court (migration
`20261228040000_console_auto_assign`). Phase 3 TV display built (28 December 2026): keyed
public read-only board (`/live/<key>`), full-screen console TV mode (no key), live courts
with timers and the next 5 queue matches; refreshes every 5 seconds (migration
`20261228050000_console_tv_key`). Tests in `tests/console.test.ts`.
Written: 28 December 2026. Backlog item 9 in `docs/PLAN.md`.

Reference: CourtCut's Match Day pages (Live Console, Match Queue, event dashboard and TV
display screenshots of 28 December 2026). CourtCut runs match day as a queue plus court
assignment: matches move to a court when one frees up; each live court shows elapsed time,
not a clock start time. The division start time appears on the TV display.

## 1. Goal

Give the tournament director one screen for match day: what is live on each court, which
match is next from any division or pool, and a timer per court. No fixed timetable is
written to matches; the Event Planner stays a plan.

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
  console says it is live; returning a match to the queue sends no notice. The match page
  **Start match** button sends the same court call when the match already has a court
  (tournament or league match), using the same event, division, round and team details,
  and its message shows the player count and email results. The message stays on the page
  after the refresh (in the page link, like the console banner).
- Guards (pure `assignProblem`): court must be active and belong to the club; no live match
  on that court; no player still in a live match; both teams set; match still scheduled.
- Court timer safety: `startMatch` (match page Start button) sets `startedAt` when empty;
  reopening a match clears it. Existing live matches were backfilled from `updatedAt`.
- Tests: queue order, waiting-on-players, open courts, every assignment guard, elapsed
  time format and maths.

## 3. Phase 2 — auto-assign and queue order (done 28 December 2026)

- Migration `20261228040000_console_auto_assign`: `Tournament.autoAssign` (default false)
  and `Match.queueOrder` (nullable).
- Auto-assign switch on the console card: **Off/Paused** or **On**. Turning it on fills the
  open courts at once; **Pause auto-assign** turns it off. While it is on, **Run
  auto-assign now** fills open courts again, and saving a final score (`completeMatch`)
  fills the court that just freed.
- Plan (pure `autoAssignPlan`): open active courts in court name order; for each court take
  the first queue match whose two teams are set and whose players are all free. A player
  picked for one court is busy for the rest of the run. It stops at the first court with
  no fit. Each auto-sent match gets the same court call (in-app notice plus email when
  Resend is set up). The banner lists the matches and courts, then the player and email
  counts.
- Returning a match to the queue does not start auto-assign; its court stays open until
  the next final score or **Run auto-assign now**. This gives the organiser time to change
  the queue before the match goes out again.
- Queue order: up/down arrow buttons on each queue row (`moveQueueMatchAction`). A move
  saves `queueOrder` 1..n for the whole queue. Sorted queue order comes first, then the
  default sort (ready first, time, division, round, number). Manual sends show the queue
  in this order; auto-assign uses it too.
- Server helpers in `src/lib/court-calls.ts` (`notifyCourtCall`, `autoAssignTournament`),
  shared by the console actions, the auto-assign run and match completion.

## 4. Phase 3 — TV display (done 28 December 2026)

- Migration `20261228050000_console_tv_key`: `Tournament.tvKey` (nullable, unique).
  The key is 24 random bytes as base64url text (32 characters); the TV digest is the text,
  without a sign-in. A null key means the TV display is off.
- **TV display card** on the console: **On** or **Off**. While off: **Turn on TV display**
  makes a new key and shows the address (`<origin>/live/<key>`) with a Copy link button.
  While on: **New link** replaces the key (the old address stops at once), **Turn off TV
  display** clears it, and the address is shown. **Open TV mode** opens the console TV mode.
- **Public keyed page** `/live/<key>` (outside the manage sign-in): read-only board for one
  tournament; an unknown or turned-off key shows the 404 page. The page says `noindex` and
  shows only public match data: court, teams, player names on court, division, pool/round,
  match number and timer. No emails, no buttons that change anything.
- **Console TV mode** `/manage/tournaments/[id]/console/tv`: the same board in full screen,
  needs the manager sign-in and no key. Has a **Full screen** button and an **Exit TV mode**
  link back to the console.
- Board (shared `TvBoard`): active courts in court name order; a live court shows the timer,
  division and stage, both teams and their players; an open court says it is free. **Next
  up** lists the first 5 queue matches in queue order (pure `nextUp`), labelled **Ready** or
  **Waiting for <Court>**.
- Refresh: client `TvRefresh` calls `router.refresh()` every 5 seconds while the tab is
  visible; court timers tick on their own.
- Banner notices after on/new link/off give the address or confirm the old one stopped.

## 5. Later phases (not built)

- Phase 3 (rest) — audio court calls, referee kiosk, player calls by email/SMS (backlog
  item 2).
- Phase 4 — same console for leagues and club events; club-wide court board across events
  on the same day.

## 6. Open choices

- The TV board shows only the active courts of the club. A tournament that uses only some
  club courts would show the other active courts as open; a per-tournament court list is
  not built yet.
- The board shows player names on court. If a club wants team names only on a public TV,
  that is a small change.
- The queue treats "player is still playing" across the whole tournament. Other events at
  the same club on the same day are not checked yet.
- Live matches without a court number (started from the match page) show on no court card;
  the match page can give them a court.
- Auto-assign runs when the switch goes on, when a final score is saved, and on "Run
  auto-assign now". It does not run on a timer or when a page loads. If a court frees
  another way (a match is returned to the queue, or a match is deleted), press "Run
  auto-assign now".
- Queue order is moved with up/down arrows, not drag and drop.
