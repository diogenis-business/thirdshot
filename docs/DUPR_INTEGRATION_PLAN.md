# ThirdShot — Optional DUPR Result Submission: Integration Plan

Status: phases 1–2 built on 29 December 2026 (see section 9). The live UAT singles flow was verified on 29 December 2026 (see `docs/DUPR_COMPLIANCE.md` section 6).
Written: 22 December 2026.

References:

- DUPR Partner API docs: <https://dupr.gitbook.io/dupr-raas>
- Match upload rules: <https://dupr.gitbook.io/dupr-raas/integration-checklist/match-upload-and-management>
- SSO login: <https://dupr.gitbook.io/dupr-raas/integration-checklist/sso-login>
- Ratings and webhooks: <https://dupr.gitbook.io/dupr-raas/integration-checklist/ratings-and-webhooks>
- User gating: <https://dupr.gitbook.io/dupr-raas/integration-checklist/user-gating>
- Developer FAQ: <https://dupr.gitbook.io/dupr-raas/reference/developer-faq>

---

## 1. What CourtCut does (what we can see from outside)

CourtCut is a pickleball platform with a DUPR connection. From their public pages and CSS we saw:

- Their tournament software page lists "Registration · Payments · DUPR · Partner finding · Brackets · Auto-assign · SMS · Email blasts · Live results" and says results are "submitted to DUPR".
- Their tournament detail pages show a statement about DUPR per event. Some say "ALL RESULTS REPORTED TO DUPR". Some say results go to "CourtCut's internal rating system, but NOT DUPR". So the organizer chooses per event.
- Their league page says: "Each league can send eligible match results to official DUPR, update CourtCut Ratings, do both, or skip rating updates."
- Their privacy policy lists DUPR as a service used "for ratings and results, if you connect your DUPR account". Club pages tell players to connect their DUPR account first.
- Their profile has a DUPR sign-in flow and shows the player's DUPR ID and rating.

What we cannot see from outside:

- Their exact backend fields, their error handling, their retry logic, and whether they use the DUPR partner API for every event.
- Whether they link matches to a DUPR club (`CLUB` source) or submit as `PARTNER`. Their club pages mention "Club" ratings next to DUPR ratings, which suggests their own rating system is separate.

What this plan copies from CourtCut:

- A per-event switch (off by default): send results to DUPR, or not.
- Players connect their own DUPR account; the platform never asks for a typed DUPR ID.
- The organizer submits, retries and removes results, and sees the status per match.

Everything below this line follows DUPR's published partner rules, not CourtCut's code.

---

## 2. What DUPR requires from a partner platform

These are DUPR's own rules for any platform that submits results.

1. **Partner onboarding.** DUPR gives each partner a Client Key and Client Secret, plus a test system (UAT) with test users and a test club. Partner API calls use a bearer token made from the key and secret. That token lasts 1 hour.
2. **Account connection by DUPR sign-in only (SSO).** The player signs in to DUPR inside an iframe on our site. This is the only allowed way to connect a DUPR account. Typing a DUPR ID by hand is not allowed for players, organizers or admins.
   - Player access token: 30 days. Refresh token: 90 days, rotated on each refresh. If the refresh token expires, the player signs in again.
   - The player token is read-only. It cannot change data at DUPR.
3. **DUPR rating must show on the player profile and stay current.** After a player connects, we get their rating. We must then register one HTTPS webhook URL and subscribe each connected player to rating updates. DUPR calls our URL when a rating changes. It also sends a seed event with the current rating each time we subscribe.
4. **Account status checks (entitlements).** DUPR gives each user a list of entitlements for tournaments and leagues. Every player in a submitted match must have `BASIC_L1`. If it is missing, the player is restricted (banned or not eligible). We may cache the result for 24 hours.
   - Platforms must also support premium events (`PREMIUM_L1` only). This is required for full partner status.
5. **Submission rights.** Only tournament directors, admins or the match owner may create, update and delete matches. Normal players cannot submit.
6. **Match data.** Each match needs a unique identifier, date, four player DUPR IDs, per-game scores, format, match type, event name and bracket name. Source is `PARTNER`, or `CLUB` with a DUPR club ID. DUPR returns a `matchCode`. We must save it to update or delete the match later.
7. **Partner review.** Before production keys, we send DUPR our site link, test accounts and a short note that shows how we meet each rule, with test steps. Review takes up to 10 business days.

If we never submit results and only show ratings, items 2–4 still apply.

---

## 3. Limits and rules

| Area | Rule |
| --- | --- |
| Match upload | One match per call, or up to 100 matches in one bulk call. |
| Identifier | Unique per new match. Never reuse, even after a delete. A new match needs a new identifier. |
| Students / players | No player may appear twice in one match. |
| Scores | Games must have a winner (no ties). Up to 5 games. Format is `SINGLES` or `DOUBLES`. Match type is `SIDEOUT` or `RALLY`. |
| Date | `yyyy-MM-dd`. Today or the past only, with a +24 hour timezone grace. |
| Source | `PARTNER` with no club ID, or `CLUB` with a valid DUPR club ID. |
| Unconnected players | Submitting is technically possible, but DUPR hides that match from us and blocks rating subscriptions for that player. We should block submission until every player is connected. |
| Rating subscriptions | Subscribing an unconnected user returns an error. |
| Webhook | One HTTPS URL per partner account. Must answer `200` in a few seconds, including during DUPR's test handshake. |
| Rate limits | All partner endpoints are rate limited. A `429` means wait and retry. |

Other technical facts from the API description: error responses include a request ID (give it to DUPR support); base URLs are UAT `https://uat.mydupr.com/api` and production `https://prod.mydupr.com/api`; DUPR is contacted at **tech@mydupr.com**.

---

## 4. Fit with ThirdShot today

| Need | Today in ThirdShot | Gap |
| --- | --- | --- |
| Player DUPR identity | `PlayerProfile.duprId` typed by the player | Not allowed by DUPR. Must come from SSO. |
| Player DUPR rating | `duprDoubles`, `duprSingles`, `duprReliability` typed by the player | Not official. Must come from DUPR and update by webhook. These fields can stay as "club rating". |
| Teams and players | `Team`, `TeamMember` (user), `Team.captainId` | Enough to find the players in a match. Need to check team has the right player count (1 for singles, 2 for doubles). |
| Matches | `Match` with `teamAId`, `teamBId`, `status`, `completedAt`, `games: MatchGame[]` | Enough for the payload. Missing: DUPR submission status and `matchCode`. |
| Event context | `Match.tournamentId`, `divisionId`, `leagueId`, `leagueDivisionId`, `bracketId` | Enough for event and bracket names. |
| Match type | `Division.gamesTo`, `bestOf`; no sideout/rally field | Add `duprMatchType` on tournament/league, default `SIDEOUT`. |
| Opt-in switch | None | Add `duprSubmit` on `Tournament` and `League`, default `false`. |
| Organizer rights | Club owner, tournament director, platform admin, league organizers | Reuse these checks. |
| Demo site | `DEMO_DATA=true`, no real payments | Must never call DUPR. Feature stays off on demo. |
| Secrets | Freebuff project secrets / Vercel env vars | Add DUPR keys as secrets. Never in the repo. |

Decisions we need from you before building:

1. **Manual DUPR fields.** DUPR forbids typed DUPR IDs. Proposal: rename the manual fields to "Club rating", remove `duprId` entry from the profile form, and show DUPR ID and rating only on the connected DUPR card. Organizers could still set a club rating.
2. **Which matches submit.** Proposal: every completed singles or doubles match in an opted-in event, except matches with no games or a missing player. Round-robin, pool and playoff matches all count. Canceled or walkover matches are skipped.
3. **Edits after submit.** Proposal: a score edit updates the DUPR match; deleting a match deletes the DUPR match. Both need the saved `matchCode`. If DUPR already removed the match, show the error and let the organizer retry.
4. **Club source.** Proposal for v1: submit as `PARTNER` (no club ID). DUPR clubs are a separate system from our clubs. Linking our club to a DUPR club can come later.
5. **Premium events.** DUPR requires the option for partners in full standing. Proposal: add `duprPremiumOnly` later, or ask DUPR during onboarding whether our event types need it for v1.

---

## 5. What we would build

### 5.1 Data model (new Prisma models and fields)

`DuprConnection` (one per user):

- `userId` (unique), `duprId`, `duprName`
- `accessTokenEnc`, `refreshTokenEnc`, `accessTokenExpiresAt`, `refreshTokenExpiresAt`
- `doublesRating`, `singlesRating`, `doublesReliability`, `singlesReliability` (nullable)
- `entitlementsJson`, `entitlementsFetchedAt`
- `connectedAt`, `disconnectedAt`, `webhookSubscribed`

`DuprMatchSubmission` (one per ThirdShot match):

- `matchId` (unique), `identifier` (unique), `status`: `PENDING | SUBMITTED | FAILED | SKIPPED | REMOVED`
- `matchCode`, `hashedMatchCode`, `lastError`, `attempts`
- `requestJson` (last payload sent), `submittedById`, `submittedAt`, `updatedAt`

Event fields:

- `Tournament.duprSubmit` (Boolean, default false), `Tournament.duprMatchType` (String, default `SIDEOUT`)
- `League.duprSubmit` (Boolean, default false), `League.duprMatchType` (String, default `SIDEOUT`)

Optional: `Match.duprExcluded` (Boolean, default false) so an organizer can skip one match.

### 5.2 Player flow (profile page)

- New "DUPR" card on `/profile`: shows connected state, DUPR ID, doubles/singles rating and last update time. Button: Connect DUPR account.
- Connect opens the DUPR SSO iframe (`https://dashboard.dupr.com/login-external-app/<base64 clientKey>`). The page listens for the `message` event, then a server action saves the tokens (encrypted), fetches entitlements, subscribes the player to rating updates and asks for a rating seed.
- Button: Disconnect. This clears our tokens and unsubscribes the player from rating updates.
- If a token refresh fails or the user revoked access at DUPR, the card asks them to reconnect.
- "Club rating" card keeps the old manual fields. No DUPR ID field.

### 5.3 Room for organizer (tournament and league)

- Tournament/league form: switch "Send results to DUPR" (off by default) and match type (Sideout / Rally).
- New admin tab or section "DUPR results":
  - Lists completed matches with a status column: Not sent, Sent, Failed, Skipped (with reason), Removed.
  - Each row shows why a match is not eligible (player not connected, player restricted `BASIC_L1`, no games, not a singles/doubles match, missing team).
  - Button "Submit" for one match, and later "Submit all eligible".
  - A note on the public event page: "Results from this event are sent to DUPR" when the switch is on.
- Automatic submit after a score is saved, when the switch is on. On failure, the row shows the error and a Retry button. The local result always saves first; DUPR failure never blocks scoring.

### 5.4 Server pieces

- `src/lib/dupr.ts`: typed DUPR client. Token cache (1 hour partner token), create / update / delete match, bulk create, subscribe / unsubscribe rating, get entitlements. Timeouts, `429` retry with backoff, request ID in logs.
- `src/lib/dupr-payload.ts`: builds the payload from a ThirdShot match. Pure function, easy to test.
- `src/app/api/dupr/webhook/route.ts`: accepts rating events and seed events, answers `200` fast, verifies the payload shape, updates `DuprConnection` ratings.
- `src/lib/secrets.ts` (or similar): encrypt/decrypt user tokens with a key from env (`DUPR_TOKEN_KEY`).
- Env vars: `DUPR_CLIENT_KEY`, `DUPR_CLIENT_SECRET`, `DUPR_ENV` (`uat` or `prod`), `DUPR_TOKEN_KEY`, `DUPR_ENABLED`.
- Every DUPR write action is a server action with a role check (club owner, tournament director, platform admin) and audit fields.

### 5.5 Safety rules

- Feature hidden when `DUPR_ENABLED` is not `true` or keys are missing. The app works the same without DUPR.
- Demo site: `DUPR_ENABLED` false. No DUPR calls from demo.
- Identifier format: `thirdshot-<matchId>-<attemptVersion>`. The version starts at 1 and goes up only if a match is deleted at DUPR and submitted again.
- Never reuse an identifier.
- Save `requestJson` before each send, so we can audit what was sent.
- Log request IDs from failed calls.

---

## 6. Phases

| Phase | Work | Exit condition |
| --- | --- | --- |
| 0. Access | Contact DUPR for partner access. They need: platform name and link, what we want to do, contact details. Get Client Key/Secret, UAT, test users and test club. | Keys in project secrets; UAT works. |
| 1. Connect | Prisma models + migration; token encryption; SSO iframe on profile; entitlements; rating seed; webhook endpoint + subscription; profile card; manual DUPR fields renamed and locked; rate cached 24h. | A test user can connect, see their DUPR rating, and disconnect. Rating updates arrive by webhook. |
| 2. Submit | Event switch and match type; payload builder; eligibility check; single-match submit; automatic submit on score save; update on edit; delete on cancel/remove; status list with errors and retry. Test in UAT only. | UAT test matches appear in DUPR with correct scores, and updates and deletes work. |
| 3. Partner review | Compliance note, test accounts, step-by-step test guide to DUPR. Fix what they ask. | Production keys approved. |
| 4. Production | Set production keys on the real site only; turn on `DUPR_ENABLED`; first real event tested with a small division; monitor errors. | One real event submitted and correct at DUPR. |
| 5. Later | Bulk submit (up to 100); premium events (`PREMIUM_L1`); DUPR club link; notification when a result is accepted; rating history. | As needed. |

---

## 7. What to build first

Start Phase 0 right away: the DUPR access and review wait is the main schedule risk (up to 10 business days for review, plus onboarding).

Then build Phase 1 (connect + rating + webhook). Reason: no result can be submitted for a player who has not connected by SSO, and every eligibility check depends on connection and `BASIC_L1` status. It also fixes the current mismatch where players type DUPR IDs and ratings by hand.

Phase 2 starts in parallel once UAT keys arrive. The payload builder and payload tests need no live DUPR account, so they can be written before keys arrive.

Suggested first release scope: tournaments and leagues, singles and doubles, `SIDEOUT` only, `PARTNER` source, submit after each match or by hand, no bulk, no club link, no premium events.

---

## 8. Open questions

1. Do we want to apply to DUPR now? Contact is tech@mydupr.com. We need to send our platform name, site link, test accounts and short description.
2. Manual DUPR ID and rating fields: OK to rename them as "Club rating" and remove typed DUPR IDs?
3. First event type to support: tournaments only, or leagues too, from the start?
4. Submit automatically when a score is saved, or only when the organizer clicks Submit?
5. Should players see "Submitted to DUPR" on their match history and public pages?

---

## 9. Built on 29 December 2026 (phases 1–2)

What was built, and the choices taken on the open questions:

- **Manual DUPR fields.** The typed DUPR ID field is removed and the profile action no longer saves it. The manual doubles and singles numbers and reliability are labelled **club ratings**. The official DUPR rating comes from the connection and shows on Profile and on the public player profile. Old seeded `duprId` values stay in the database but are no longer shown or used. From 29 December 2026, division rating checks, team average checks and rankings also use the connected official DUPR rating; the demo site uses its demo club ratings as a stand-in because it has no DUPR connections. Manual club ratings stay on the profile form and show as labelled club ratings on the profile, dashboard and admin user list when no official rating exists (the dashboard and admin badge use the connected official DUPR rating when DUPR is on).
- **First event types.** Tournaments and leagues both have a **Send results to DUPR** switch (off by default) and a DUPR match type (Sideout or Rally).
- **When matches send.** Automatically after a score is saved, when DUPR is on and the event switch is on. The organizer can also send, update in DUPR, retry, send all eligible and remove matches from the DUPR tab of the event.
- **Source.** `PARTNER`, no DUPR club ID. No club link.
- **Data.** Migration `20261229020000_dupr_integration` adds `DuprConnection`, `DuprMatchSubmission`, `DuprSetting`, and `duprSubmit` / `duprMatchType` on `Tournament` and `League`. Applied to the production and demo databases (22 migrations).
- **Code.** `src/lib/dupr.ts` (pure rules and HTTP client), `src/lib/dupr-server.ts` (database side), `src/components/client/DuprConnect.tsx` (SSO dialog), `src/components/app/DuprResultsPanel.tsx`, `/manage/tournaments/[id]/dupr`, `/manage/leagues/[id]/dupr`, `/admin/dupr`, `/api/dupr/webhook`, `/api/dupr/sso`, `src/app/actions/dupr.ts`. The profile page, public player profile, tournament and league forms, score completion, manage tabs and admin navigation were updated.
- **Tests.** `tests/dupr.test.ts` (32 tests, fake fetch) and `tsc --noEmit` pass. The production build passes.
- **Live UAT check (29 December 2026).** With the UAT keys in the site environment, the partner token, webhook registration, SSO connect for two users, match create, update, delete, re-send with a new identifier, rating webhook updates and the public profile display all worked. The live test found and fixed two remove cases: a DUPR server error is retried, and a match already deleted at DUPR is recorded as Removed (a later send creates a new match with the next identifier version). Doubles with four connected players and the organizer and admin pages in a browser are still to check. Premium-only events (`PREMIUM_L1`) were built on 29 December 2026: organizers can mark a tournament or league **DUPR+ members only**, and players without `PREMIUM_L1` are blocked from registering, single-night sign-ups, team entry and substitute entry. Stale entitlements are refreshed from DUPR first. The blocked path and the allowed path were verified live on 29 December 2026 (User 2 was upgraded to DUPR+ with a Stripe test card and registered; Users 1, 3 and 4 stayed blocked). See `docs/DUPR_COMPLIANCE.md` section 6 for details and section 4 for the remaining gaps (club link, team ties, official ratings in rankings, browser click-through).
