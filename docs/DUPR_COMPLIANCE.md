# ThirdShot — DUPR partner compliance summary and review guide

Status: 29 December 2026. Covers the UAT integration built on this date. The singles flow was tested live against the DUPR UAT API on 29 December 2026 (see section 6).

Platform link: <https://thirdshot-app.vercel.app>

References:

- Partner API docs: <https://dupr.gitbook.io/dupr-raas>
- Integration checklist: <https://dupr.gitbook.io/dupr-raas/integration-checklist/sso-login>
- Review process: <https://dupr.gitbook.io/dupr-raas#steps-for-integration-review>

## 1. How to turn on DUPR on the site

Environment variables (Vercel project settings, Production):

| Name | Value |
| --- | --- |
| `DUPR_ENABLED` | `true` |
| `DUPR_ENV` | `uat` (test) or `prod` (production keys) |
| `DUPR_CLIENT_KEY` | Client Key from the DUPR secure link |
| `DUPR_CLIENT_SECRET` | Client Secret from the DUPR secure link |
| `DUPR_TOKEN_KEY` | Recommended: 64 hex characters (for example `openssl rand -hex 32`) for token encryption. Without it, a key is derived from the client secret. |
| `DUPR_WEBHOOK_URL` | Optional. Default is `APP_URL` + `/api/dupr/webhook`. |

The Client ID is not used by this integration. The demo site has `DEMO_DATA=true`, so it never calls DUPR even when keys exist.

With the keys in place:

1. Sign in as platform admin and open `/admin/dupr`.
2. Click **Register webhook**. DUPR calls the URL during registration; the site answers `200 OK` on GET and POST `/api/dupr/webhook`.
3. Click **Request fresh ratings for connected players** after the webhook is registered. Each new connection is also subscribed automatically.

## 2. Requirement map

### SSO Login (all users)

- A player connects from **Profile → DUPR → Connect DUPR account**. The button opens a dialog with the DUPR iframe: `https://uat.dupr.gg/login-external-app/<base64 clientKey>` (UAT) or `https://dashboard.dupr.com/login-external-app/<base64 clientKey>` (production).
- The browser listens for DUPR's postMessage, then sends the user token and refresh token to `/api/dupr/sso`. The server checks the token with `GET /public/user/info`, reads entitlements from `POST /subscription/active`, reads the rating from `GET /user/v1.0/{duprId}`, and saves the link.
- Tokens are encrypted with AES-256-GCM (`DUPR_TOKEN_KEY`). The plain tokens are never stored or sent to the page.
- Access tokens refresh through `GET /auth/v2.0/refresh` with the `x-refresh-token` header. The rotated refresh token is saved. If the refresh token has expired, the player is asked to connect again.
- **Disconnect DUPR account** unsubscribes the player from rating updates and deletes the saved tokens and ratings.
- Typed DUPR IDs are not accepted anywhere. The old DUPR ID field is removed from the profile form; manual rating numbers are labelled **club ratings**. Manual club ratings are not official DUPR ratings and are not sent to DUPR. Division rating checks, team average checks and rankings use the official DUPR rating from the connected account instead of the club ratings. The demo site (`DEMO_DATA=true`) has no DUPR connections, so there its demo club ratings stand in when no official rating exists.
- A DUPR ID can be linked to only one ThirdShot account at a time.

### Ratings and webhooks

- The connected player's official DUPR doubles and singles ratings show on **Profile** and on the public player profile (`/players/[username]`). The profile card also shows the eligibility state and the last update time.
- The webhook endpoint is `POST /api/dupr/webhook`. It accepts the `RATING` and `RATING_SEED` events (envelope `clientId`, `event`, `message`; `message.duprId`, `name`, `timestamp`, `rating`, `metrics`) and updates the player's ratings by DUPR ID. It answers `200 OK` quickly, including for the registration handshake.
- Each connected player is subscribed to the `RATING` topic on connect with `POST /user/v1.0/subscribe/webhook-event` (`{ duprIds, topic: "RATING" }`). DUPR's seed event provides the current rating. `RATING_SEED` events with null ratings clear the rating.
- The **Refresh DUPR rating** button on Profile re-reads the rating from DUPR and subscribes again, which asks DUPR for a fresh seed.
- The webhook has no signature header (DUPR publishes none); the handler only changes ratings for DUPR IDs already stored by a completed SSO sign-in.

### User gating (entitlements)

- Entitlements are read from `POST /subscription/active` with the player's user token and stored as `{ tournaments, merchandise }`. Unknown resource keys are ignored. They are cached for at most 24 hours.
- Before a match is sent, any entitlement cache older than 24 hours is refreshed. If a player's `BASIC_L1` is missing, the match is blocked with the player's name and the reason ("not eligible for rated DUPR play"). If eligibility cannot be checked, the match is blocked with "DUPR eligibility for … has not been checked".
- `PREMIUM_L1` is stored and shown as "DUPR+ member" on Profile.
- **Premium events (DUPR+ members only).** Organizers can tick **DUPR+ members only** on a tournament or league (off by default). When it is on, every player must hold `PREMIUM_L1` in `tournaments`: the player and their partner at self-registration for a tournament or league, single-night league sign-ups, a player or partner added by an organizer, and a player added to a team or as a substitute. Before the check, any saved entitlement older than 24 hours (or never fetched) is refreshed from DUPR with the player's user token. A player who has not connected DUPR is blocked; a player without `PREMIUM_L1` is blocked; if eligibility cannot be checked (no DUPR connection, expired session, or a DUPR error), the entry is blocked with "DUPR+ eligibility for … could not be checked". The public event page shows that the event is for DUPR+ members only.
- When DUPR is not turned on, the switches are hidden and the saved flags are kept as they are.

### Match upload and management

- Only club owners, admins, staff with the tournament or league permission, and platform admins can send, update or remove matches. Normal players cannot submit matches.
- The organizer turns on **Send results to DUPR** on a tournament or league (off by default) and chooses the DUPR match type (Sideout or Rally). The public event page then states that results are sent to DUPR.
- Completed singles and doubles matches are sent automatically when a score is saved, when DUPR is on and the event switch is on. A DUPR failure never blocks saving the local result; the error is saved on the match and shown on the DUPR tab.
- The **DUPR** tab (`/manage/tournaments/[id]/dupr`, `/manage/leagues/[id]/dupr`) lists each completed match with its status (Sent, Failed, Not sent, Removed), DUPR match code, eligibility reason or last error, and these actions: Send to DUPR, Update in DUPR, Retry send, Send all eligible, Remove from DUPR.
- Create uses `POST /match/v1.0/create` with `matchSource: "PARTNER"`, no `clubId`, `matchPlayType` `TOURNAMENT` or `LEAGUE`, and the team scores per game. Only played games are included, in order, numbered from game 1.
- Update uses `POST /match/v1.0/update` with the saved numeric `matchCode` in `matchId` and the original identifier.
- Remove uses `DELETE /match/v1.0/delete` with the saved `matchCode` and the original identifier.
- Identifiers have the form `thirdshot-<matchId>-<version>`. Every new create uses a higher version, so an identifier is never reused after a delete, a failed send or a removal.
- Checks before a send: match status is COMPLETED; event switch is on; teams have 1 player each (singles) or 2 each (doubles); no substitutes counted; no player appears twice; every player has a connected DUPR account with a DUPR ID and `BASIC_L1`; at least one game and at most 5; game numbers start at 1 with no gaps; every game has a winner; the match date is not in the future. The match date is the UTC date of `completedAt`.
- **Not sent:** team tie matches (custom team ties and MiLP v4) because the players change from game to game; matches with more than 2 players a team; bulk upload; historical matches from before the switch was turned on (use **Send all eligible** to send completed matches of an opted-in event).

### Club integration

Not used. Matches are submitted as `PARTNER` with no `clubId`. ThirdShot clubs are not linked to DUPR clubs, and no DUPR club membership calls are made.

### Support requirement

- Public contact page: `/contact` (stored messages are handled by the platform admin inbox at `/admin/messages`).
- Each public event page shows the organizer contact details. The DUPR results page and the admin DUPR page link to the contact page for match disputes.
- A player can edit or remove a result through their organizer, or contact support through `/contact`.

## 3. Test steps for the DUPR review team

Test accounts: the four ThirdShot accounts match the four DUPR UAT test users (emails `diogenis.test1@gmail.com`, `diogenis.test2@gmail.com`, `diogenis.work@gmail.com`, `diogenis.inbox@gmail.com`). The shared test password is in the review email (section 5). Each player then connects DUPR from Profile.

1. Open <https://thirdshot-app.vercel.app> and sign in with one of the test accounts.
2. Open **Profile → DUPR → Connect DUPR account**. Sign in with the matching DUPR UAT user on DUPR's page and accept the consent screen. The dialog closes and the profile shows the DUPR ID, doubles and singles ratings, and "Eligible" for rated play.
3. Sign in as an organizer (club owner or admin), open a tournament and turn on **Send results to DUPR** on the Overview tab. Leave the match type as Sideout unless your test uses rally scoring.
4. Have four connected test players in a doubles division (or two for singles). Enter and save a final score in the bracket or schedule.
5. Open the **DUPR** tab of the tournament. The match shows **Sent** with a DUPR match code. Check the match in DUPR UAT.
6. Change the score and save it again. The DUPR tab offers **Update in DUPR** (and updates automatically on the save). Check that the match changed in DUPR.
7. Click **Remove** on a sent row. The row shows **Removed** and the match is removed at DUPR. **Send again to DUPR** sends it with a new identifier.
8. To see a rating change webhook, submit a match where a connected test player plays and wait for DUPR to post `RATING` to `/api/dupr/webhook`; the player's profile rating updates.
9. Premium events: as an organizer, tick **DUPR+ members only** on a tournament or league and save. A player without `PREMIUM_L1` (for example a user with only `BASIC_L1`, such as Users 1, 3 or 4) who tries to register, sign up for a single night, or be added to a team gets the block message "… is not a DUPR+ member. This event is for DUPR+ members only." User 2 now holds `PREMIUM_L1` and can enter.

Unit tests: `npm test -- tests/dupr.test.ts` covers payload building, eligibility checks, webhook parsing, entitlements, token encryption/branding, SSO URL and the HTTP client calls (create, update, delete, webhook registration, rating subscription, user info, entitlements, token refresh, 429 retry). These tests use a fake fetch; they do not call DUPR.

## 4. Open items before production keys

1. **Premium events** (`PREMIUM_L1` gating) are built. Both paths were tested live on 29 December 2026 (section 6): User 2 was upgraded to DUPR+ in UAT with a Stripe test card and registered through the event's register form; Users 1, 3 and 4 stayed blocked. Only the tournament register form was used for the live entry; the league register form, single-night sign-up, organizer entry, team add and substitute add use the same gate function and unit tests.
2. **Live UAT check**: the singles, doubles and premium paths (allowed and blocked) are verified live against the DUPR UAT API (section 6). The tournament and league organizer pages, the public notes and the registration form (User 2 allowed, User 3 blocked) were clicked through in a real browser on 29 December 2026 (section 6). Still to check in a real browser: the admin DUPR pages.
3. **Four UAT test emails** were sent and the four DUPR UAT users are verified. DUPR set up the UAT test club (ID `5286532964`, User 1 as club director). ThirdShot does not submit through DUPR clubs, so the club is not used (we submit as `PARTNER` with no club ID). DUPR asks User 1 to reset the password and set up an authenticator app before using club administration.
4. **Official ratings in checks and rankings** (done 29 December 2026). Division rating checks (tournament and league registration, organizer tournament and league entries, team adds, division range edits), team average displays and checks, the prep wizard rating check, brackets, the tournament players page, club leaderboard and member table, and the rankings page now read the connected official DUPR rating (`DuprConnection.doublesRating` / `singlesRating`, with the other official rating as fallback when the main one is missing). On the live site, manual club ratings are ignored where there is no connected account. On the demo site only (`DEMO_DATA=true`), the demo club ratings stand in when no DUPR connection exists. Manual club ratings stay on the profile form. They show as labelled club ratings on the profile, dashboard and admin user list when no official rating exists; the admin user list badge and the dashboard rating box use the official DUPR rating when DUPR is connected. The profile form hints and the profile "How it is used" list now say that rating checks, team averages and rankings use official DUPR ratings. Single-night league sign-ups (`registerLeagueNightsAction`) use the same official ratings: in a division with a rating range, a single-night player needs a connected DUPR rating, or the sign-up is blocked with "Connect your DUPR account with a … rating before signing up for single nights in a division with a rating range." In a singles division (team size 1), the range checks the player's own rating, so an out-of-range sign-up is blocked with the same message as a whole-season singles entry. In a team division, the range is a full-roster average and a single-night player has no team or roster at sign-up (like a substitute, they are not part of the roster average). The range check stays on registered rosters and does not block single-night sign-ups; the single-night form states this rule. Tests in `tests/register-league-nights.test.ts`.
5. Resetting a draw deletes local matches. Remove sent matches on the DUPR tab first; the DUPR records are not deleted automatically by a draw reset.
6. Webhook bodies are not signed, so the endpoint cannot prove a caller is DUPR; it only updates players already linked by SSO.
7. **Remove right after a send or update**: DUPR UAT can answer a delete with a temporary server error when the match was just created or changed. The site tries the delete up to 3 times, then asks the organizer to try again in a moment. A match already deleted at DUPR is recorded as Removed, and a later send creates a new match with the next identifier version.

## 5. Review email to DUPR (tech@mydupr.com) — final UAT results

To: tech@mydupr.com
Subject: ThirdShot — UAT integration review request (final UAT results)

Hello DUPR team,

ThirdShot is ready for the UAT integration review. We completed live UAT tests on 29 December 2026, including the premium (DUPR+ members only) allowed and blocked paths.

- Platform link: https://thirdshot-app.vercel.app
- Test accounts (same email addresses as the DUPR UAT users; password for all four: Ts-ueoEKLBB):
  - User 1: diogenis.test1@gmail.com — DUPR UAT club director; holds BASIC_L1 only (no PREMIUM_L1)
  - User 2: diogenis.test2@gmail.com — DUPR+ in UAT: BASIC_L1, PREMIUM_L1, VERIFIED_L1
  - User 3: diogenis.work@gmail.com — holds BASIC_L1 only (no PREMIUM_L1)
  - User 4: diogenis.inbox@gmail.com — holds BASIC_L1 only (no PREMIUM_L1)
- Test club: not required for our integration (we submit as PARTNER without a clubId). The UAT test club from DUPR (ID 5286532964) is not used.

How we meet the checklist:

- SSO Login: all players connect through the DUPR iframe on Profile. Manual DUPR IDs are not allowed. Tokens are encrypted at rest, refreshed, and removed on disconnect.
- Ratings and Webhooks: the official DUPR rating shows on Profile and the public player profile. We registered the RATING webhook at https://thirdshot-app.vercel.app/api/dupr/webhook and subscribe players on connect (RATING, with the seed event).
- User Gating: we read entitlements from /subscription/active and cache them for at most 24 hours. A match is blocked when a player's BASIC_L1 is missing. For premium events, organizers can mark a tournament or league DUPR+ members only. Every player entering (player, partner, added team member or substitute, and single-night league players) must hold PREMIUM_L1 in tournaments. Saved entitlements older than 24 hours are refreshed from DUPR before the check. A player without PREMIUM_L1 is blocked, and so is an entry that cannot be checked.
- Match Upload and Management: organizers send results from the DUPR tab of a tournament or league. Create, update and delete are supported for singles and doubles (PARTNER source). Players cannot submit matches. Matches are sent automatically when a score is saved, and failures can be retried.
- Club integration: not used; matches are submitted with matchSource PARTNER and no clubId.
- Support: players and organizers can reach our support team through the contact page at https://thirdshot-app.vercel.app/contact.

Final UAT results (29 December 2026, site keys in Production, production database):

- SSO login: all four UAT users connected from Profile through the DUPR sign-in page. Their links, ratings and entitlements saved. Tokens are encrypted and refreshed.
- Rating webhook: registered at https://thirdshot-app.vercel.app/api/dupr/webhook; DUPR's registration call received 200. After match results were sent, RATING events updated the saved ratings (singles 3.55 and 3.45; doubles winners 3.61 and losers 3.39), and the public player profiles show them.
- Match create, update and delete: a singles match (DUPR match code 5264715573, identifier version 4) and a doubles match (DUPR match code 5449543949, identifier version 1) were accepted with matchSource PARTNER and no clubId. Updates changed the same match. Deletes removed it. Each new create used the next identifier version; no identifier was reused.
- Premium events — blocked path: with a tournament set to DUPR+ members only, Users 1, 3 and 4 were refused at registration with "… is not a DUPR+ member. This event is for DUPR+ members only." A player whose saved entitlements were older than 24 hours was refreshed from /subscription/active first, then blocked. A player without a connected DUPR account was blocked. A doubles entry with User 2 and User 3 was blocked because of User 3.
- Premium events — allowed path: User 2 completed the DUPR+ signup in UAT with a Stripe test card. After a refresh, User 2's entitlements were BASIC_L1, PREMIUM_L1 and VERIFIED_L1 in tournaments. The event register form accepted User 2's UAT Singles entry and saved a confirmed registration. The same form refused User 3 with the block message above. The test entry was removed afterwards.
- The same check covers league registration, single-night league sign-ups, organizer-added entries, team additions and substitutes.

Quick test steps:

1. Sign in at https://thirdshot-app.vercel.app with a test account and connect DUPR from Profile → Connect DUPR account.
2. As an organizer, open a tournament or league, turn on Send results to DUPR, and tick DUPR+ members only.
3. The public event page states that the event is for DUPR+ members only. A player without PREMIUM_L1 (Users 1, 3 or 4) is refused at registration; User 2 is accepted.
4. Completed matches appear on the event's DUPR tab with Send, Update and Remove actions.

Notes:

- The unpublished test club, the draft test event (DUPR UAT Test Event, divisions UAT Singles and UAT Doubles) and the test matches remain in the production database for the review.
- UAT asks User 1 (the club director) to set up an authenticator app. Until that is done, DUPR answers user-token calls for that account with HTTP 428 STRONG_MFA_SETUP_REQUIRED. ThirdShot blocks an entry it cannot check ("DUPR+ eligibility … could not be checked") and does not allow it.
- Detailed test directions are in our compliance document section 3; we can send it on request.

Thank you,

ThirdShot

## 6. Live UAT test results (29 December 2026)

Tested against the DUPR UAT API with the site keys in Production and the production database:

- **Partner token and webhook.** The partner token call succeeded and the RATING webhook was registered at `https://thirdshot-app.vercel.app/api/dupr/webhook`. DUPR called the URL during registration and the site answered `200`.
- **SSO connect.** All four UAT users connected from Profile through the DUPR sign-in page (`diogenis.test1@gmail.com`, `diogenis.test2@gmail.com`, `diogenis.work@gmail.com`, `diogenis.inbox@gmail.com`). All four links saved; entitlements returned `BASIC_L1`; all four were subscribed to the rating webhook. Their first seed events had null ratings, as expected for new UAT users.
- **Test event.** An unpublished test club (`ThirdShot UAT Test Club`) and a draft tournament (`DUPR UAT Test Event`, slug `dupr-uat-test-event`, divisions `UAT Singles` and `UAT Doubles`) with the **Send results to DUPR** switch on were created in the production database for the test. The event is hidden from the public site.
- **Create.** A completed singles match (User 1 beat User 2 11–7) was sent: DUPR accepted it and returned match code `6252945872`; the identifier was `thirdshot-<matchId>-1`.
- **Update.** The score was changed to 11–9 and sent again: DUPR accepted the update for the same match code and identifier.
- **Delete.** The first delete attempt returned a DUPR server error; a retry deleted the match (a later read returned "has been deleted").
- **Re-send after remove.** Sending again created a new DUPR match (`4740357795`) with identifier `thirdshot-<matchId>-2`. Later sends created `5164380281` (`-3`) and, after a direct delete at DUPR, `5264715573` (`-4`). No identifier was reused.
- **Doubles.** All four connected users played a two-game doubles match (User 1 + User 3 beat User 2 + User 4, 11–8 and 11–6). DUPR accepted it and returned match code `5449543949` (`thirdshot-<matchId>-1`).
- **Rating webhook.** After the match results reached DUPR, the RATING webhook updated the saved ratings. Singles: User 1 3.56655 and User 2 3.43343 after the first send, then 3.55 / 3.45 (public profiles showed "3.55 DUPR singles" and "3.45 DUPR singles"). Doubles after the doubles match: winners 3.60503, losers 3.39496 for all four players.
- **Premium events (blocked path).** With the draft test event switched to **DUPR+ members only**, the gate blocked User 2 with "DUPR Test User 2 is not a DUPR+ member. This event is for DUPR+ members only." (saved entitlements `BASIC_L1` only). The saved check time was then set 25 hours back and the gate was called again: it refreshed the entitlements from DUPR (`POST /subscription/active`, still `BASIC_L1` only), saved the new check time, and blocked the entry with the same message. A user with no DUPR connection was blocked with "… has not connected a DUPR account. This event is for DUPR+ members only." The event switch was then turned off again.
- **Premium events (allowed path).** User 2 completed the DUPR+ signup in UAT with a Stripe test card (`4242 4242 4242 4242`). **Refresh DUPR rating** (`syncDuprAccount`) then saved `{"tournaments":["BASIC_L1","PREMIUM_L1","VERIFIED_L1"],"merchandise":["PREMIUM_L1"]}` for User 2. With the test event set to **DUPR+ members only** and published, the gate allowed User 2 with the saved data and again after the saved check time was set 25 hours back (it refreshed and stayed allowed). Through the live event register form (`POST /tournaments/dupr-uat-test-event/register`), User 2's entry for **UAT Singles** was accepted: the site answered `303` to `/my-tournaments?notice=registered`, saved a `CONFIRMED` registration and a team, and sent the "You're in!" notice. At the same time, the gate blocked User 1, User 3 and User 4 (fresh saved data, `BASIC_L1` only) and blocked a User 2 + User 3 team (naming User 3). User 3's register form post was refused with "DUPR Test User 3 is not a DUPR+ member. This event is for DUPR+ members only." and saved no entry. The test entry, team, notice, temporary sessions and published state were then removed; the event is back to draft with the switch off.
- **User 1 and strong two-factor setup.** When User 1's entitlements were refreshed, DUPR answered `428 Strong two-factor (authenticator or passkey) setup is required to continue` (`STRONG_MFA_SETUP_REQUIRED`); the same answer came for other user-token calls and with a freshly refreshed token. Users 2–4 did not get this error. User 1 is the UAT club director, so this matches DUPR's note that club administration needs MFA setup. The gate handled it safely: it blocked the entry with "DUPR+ eligibility for … could not be checked. Try again in a moment." User 1 must set up an authenticator app on `uat.dupr.gg` before their entitlements can be refreshed again; the saved earlier check time from 17:05 UTC was restored, so cached entitlements stay valid for 24 hours from then.
- **Browser click-through (tournament organizer page).** In a real browser on the live site, signed in as the organizer (`diogenis.business@gmail.com`), the **DUPR+ members only** box on `DUPR UAT Test Event` was ticked and **Save tournament details** was clicked. The page showed "Tournament details saved." and the box stayed ticked after a page reload; the database saved `duprPremiumOnly = true`. The event was then published from the status form ("Status changed to published."): the public page showed "This is a DUPR+ members only tournament. Players need an active DUPR+ membership to register." next to the note that results are sent to DUPR. The box was then unticked and saved, the status set back to Draft, and the browser signed out. The event is back to draft with the switch off.
- **Browser click-through (league organizer page and public note).** A test league (`DUPR UAT Test League`, slug `dupr-uat-test-league`, division `UAT League Doubles`) was created from the organizer page in the same real browser session in the UAT test club, with **Send results to DUPR** and **DUPR+ members only** ticked. On the league overview page the box was unticked and saved, then ticked and saved again: each save showed "League details saved." and the box stayed ticked after a page reload (database `duprPremiumOnly = true`). After a division was added, the league was published from the status form ("Status changed to published."). The public **Overview** tab (`/leagues/dupr-uat-test-league?tab=overview`) showed "Results are sent to DUPR for players who connected a DUPR account" and "DUPR+ members only: players need an active DUPR+ membership to register". The box was then unticked and saved and the status set back to Draft (database `duprPremiumOnly = false`); the public page now shows the not-found page. The league stays in the UAT test club as a draft with one division.
- **Browser click-through (registration form).** With the test tournament published and set to **DUPR+ members only**, User 2 signed in on the live site, opened the register page (`/tournaments/dupr-uat-test-event/register`, UAT Singles selected), ticked the rules agreement and clicked **Complete registration**: the site went to `/my-tournaments?notice=registered` with "You're registered. Your entry and team are ready."; the entry showed as Confirmed and the database saved a `CONFIRMED` registration and team. After sign-out, User 3 signed in, opened the same form and clicked **Complete registration**: the form stayed open and showed "DUPR Test User 3 is not a DUPR+ member. This event is for DUPR+ members only."; no entry was saved for User 3. The test entry, team and notice were removed and the event was returned to draft with the switch off.
- **Official ratings in rankings (29 December 2026).** After the change was deployed, `/rankings` on the live site listed the four UAT users with their official DUPR ratings. Doubles: User 1 3.61, User 3 3.61, User 2 3.39, User 4 3.39. Singles: User 3 3.61 and User 4 3.39 (their singles rating is empty, so the doubles rating stands in), User 1 3.55, User 2 3.45. Their manual club ratings are empty in the database, so these values come from the connected DUPR accounts. `/rankings` on the demo site still listed the demo players (53 rows, e.g. Zoe Bennett 5.13, Rel. 81%) through the demo club ratings.
- **Official ratings in division checks (29 December 2026).** On the live site, the draft test event was set to published for a moment and `UAT Singles` was given the rating range 3.50–4.00. User 2 (`diogenis.test2@gmail.com`) signed in, opened `/tournaments/dupr-uat-test-event/register` with UAT Singles selected, agreed to the rules and clicked **Complete registration**. The form stayed open and showed "Team average rating 3.45 is below the minimum of 3.50 for this division." User 2's manual club ratings are empty and their official DUPR singles rating is 3.45285, so the check read the connected official rating. No registration or team was saved. The range was removed, the event set back to draft, the test session deleted and the browser signed out. Organizer manual tournament entries were checked live the same day: signed in as the organizer on `/manage/tournaments/dupr-uat-test-event/registrations`, the **Add entry** form refused User 2 in UAT Singles (3.50–4.00) with "Player rating 3.45 is below the minimum of 3.50 for this division. Choose another player or division.", and refused User 3 with User 2 in UAT Doubles (3.55–4.00) with "Team average rating 3.50 is below the minimum of 3.55 for this division. Choose another player or division." (official ratings 3.60503 and 3.39496 average 3.50). No entry or team was saved; the ranges were removed, the test session deleted and the browser signed out.
- **Official ratings on the admin user list and dashboard (29 December 2026).** After the change was deployed, `/admin/users?q=diogenis` on the live site (signed in as the platform admin) showed "DUPR 3.39" for User 4, "DUPR 3.61" for User 3, "DUPR 3.42" for User 2 and "DUPR 3.58" for User 1 (averages of the connected official doubles and singles ratings; User 3 and User 4 have no official singles rating, so only doubles counts). The admin has no DUPR connection and no rating badge. The admin dashboard showed "Club doubles —" and "Club singles —". Signed in as User 2, the dashboard showed "DUPR doubles 3.39" and "DUPR singles 3.45". The profile form hints show the new club-rating wording. The test sessions were deleted and the browser signed out. Not checked live: the demo site admin user list and dashboard (on the demo site DUPR is off, so both show club labels).
- **Official ratings in league rating-range checks (29 December 2026).** In a real browser on the live site with the UAT test league (`DUPR UAT Test League`, slug `dupr-uat-test-league`, fixed doubles, division `UAT League Doubles`): the organizer published the league ("Status changed to published.") and added the rating range 3.55–4.00 with the division edit form ("Division saved."; the division card showed "Team rating 3.55–4.00"). User 2 (`diogenis.test2@gmail.com`) opened `/leagues/dupr-uat-test-league/register`, entered the team "Rating Check Team" with partner User 3 (`diogenis.work@gmail.com`) and clicked **Complete registration**. The form stayed open and showed "Team average rating 3.50 is below the minimum of 3.55 for this division. Choose another division or partner." (official doubles ratings 3.39496 and 3.60503 average 3.50; the manual club ratings of both users are empty). On `/manage/leagues/<id>/registrations`, the organizer's **Add team entry** for User 2 with User 4 (`diogenis.inbox@gmail.com`) was refused with "Team average rating 3.39 is below the minimum of 3.55 for this division. Choose another player or division." (CONFIRMED stayed 0). The organizer changed the range to 3.45–4.00 with the division edit form ("Division saved."). User 2 submitted the same register form again: the site went to `/my-leagues?notice=registered` with "You're registered. Your team entry is ready for the season." and the database saved a CONFIRMED registration and an ACTIVE team (User 2 captain, User 3 partner). Trying to raise the minimum to 3.55 while that full team existed was refused with "Rating Check Team: Team average rating 3.50 is below the minimum of 3.55 for this division. Change that team or the range first."; the range stayed 3.45–4.00. For the roster check, the range was set back to 3.55–4.00 and **Add team entry** created "Incomplete Rating Team" with User 2 alone (an incomplete roster is allowed); on the Teams page, **Add player to roster** for User 3 was refused with "Team average rating 3.50 is below the minimum of 3.55 for this division. This roster cannot be completed with DUPR Test User 3." Cleanup: the two test registrations, teams, team members and notifications were deleted, the division rating range was cleared with the division edit form ("Division saved."), the league was set back to Draft ("Status changed to draft."; the public league page shows the 404 page), the five test sessions were deleted and the browser signed out. The division is back to 0 registrations, 0 teams and no rating range; the league is DRAFT with no test payments or notifications.
- **Missing-rating messages (29 December 2026).** A temporary test player (`Test NoDUPR`, `@nodupr_test`, `diogenis.nodupr@example.com`) was created through `/signup` in a real browser on the live site. The account had no DUPR connection, no official rating and no club rating. UAT Singles was set to 3.50–4.00 and `DUPR UAT Test Event` was published; `UAT League Doubles` was set to 3.45–4.00 and `DUPR UAT Test League` was published. Checks: (1) the player register form for the test event (UAT Singles, signed in as the test player) refused the entry with "Connect your DUPR account with a singles rating before entering a skill-bounded division."; (2) the player register form for the test league (team "NoDUPR Team" with User 3 as partner, signed in as the test player) refused the entry with "Both players need a connected DUPR account with a doubles rating before entering a division with a team rating range."; (3) the organizer manual tournament entry form (UAT Singles, player = test player) refused with "Test NoDUPR has no connected DUPR singles rating. Ask them to connect their DUPR account, or pick another player." (CONFIRMED stayed 0); (4) the organizer manual league entry form (captain = test player) refused with "Test NoDUPR has no connected DUPR doubles rating. Ask them to connect their DUPR account, or pick another player." (CONFIRMED stayed 0); (5) team add: an incomplete team "Team Add Missing Test" with User 2 was created through the organizer league entry form (CONFIRMED 1, roster 1/2), then **Add player to roster** on the Teams page for the test player was refused with "Test NoDUPR has no connected DUPR doubles rating. Ask them to connect their DUPR account, or choose another player." and the roster stayed at 1/2 players. The test player had 0 tournament registrations, 0 league registrations and 0 team memberships in the database. Cleanup: the test registration, team, team member and league notification were deleted; the test player, profile, notification and session were deleted; the division ranges were cleared; the event and league were set back to Draft (both public pages show the 404 page); the remaining test session was deleted and the browser signed out. Sessions are back to 3; the event has its 4 original teams and 0 registrations; the league has 0 registrations, 0 teams and no rating range.
- **Changes from the live test.** The remove action now retries a DUPR server error, records a match that DUPR says is already deleted as Removed, and a send or update on a match DUPR reports as deleted creates a new match with the next identifier version instead of failing.

The unpublished test event, club and matches stay in the production database for the DUPR review. User 2 now holds DUPR+ (`PREMIUM_L1`, `VERIFIED_L1`) in UAT. Not checked live: the admin DUPR pages in a real browser; and the league, single-night, organizer-entry, team and substitute gates with a DUPR+ player (covered by the same gate function and unit tests). For official ratings, the tournament registration check and the rankings page were checked live (above). Not checked live after the change: the prep rating check, brackets, club leaderboard and tournament players pages (they use the same rating helper; `tests/ratings.test.ts` covers the helper's official and demo rules, and `tests/prep.test.ts` covers the prep rating check).
