# ThirdShot — Product Plan and Reference Audit

## 1. CourtCut reference audit

Reviewed on 18 December 2026. CourtCut (courtcut.com) is a pickleball event platform with a public discovery site and a signed-in organizer/player application.

### Public pages observed

| Area | Reference route | What is visible |
| --- | --- | --- |
| Home | `/` | Search by keyword, location, dates. Featured tournament, "More Events" cards with venue, dates, player count and starting price. Create Tournament call to action. |
| Tournaments | Links point to `/clubs/{club}/tournaments/{id}` | No separate flat tournament directory was found from the homepage; events are nested under clubs. |
| Tournament detail | `/clubs/{club}/tournaments/{id}` | When, register-by date, venue, club link, contact, play notes, player count link, share button, long description with prize/format/start-time sections, registration fee tiers, event fees, Register Now. |
| Tournament players | `/clubs/{club}/tournaments/{id}/players` | Route exists; sampled response showed only title/back link. |
| Tournament registration | `/clubs/{club}/tournaments/{id}/register` | Route exists; sampled response stayed on "Loading…". Full flow not verifiable without an account. |
| Leagues | `/leagues` | Keyword, format, location, date filters. Featured league and list cards with format, player count, venue, dates, price/registration status. |
| League detail | `/clubs/{club}/leagues/{id}/.../public` | Season summary, tabs for Schedule, Standings, Playoffs, Rosters, Player Stats. Tab contents were not exposed in the sampled response. |
| Clubs | `/clubs` | Search, state filter, Near Me, paginated club cards (12 per page), Create Club. |
| Club profile | `/clubs/{club}` | Address, courts, member count, Share, tabs for Leagues/Tournaments/Events/Members, leaderboard block, archived filter. |
| Club members | `/clubs/{club}?tab=members` | Member table with DUPR Doubles, DUPR Singles, Club Doubles, Club Singles columns and outbound DUPR links. |
| Club events | `/clubs/{club}?tab=events` | Event cards such as socials and spectator passes with registration state and dates. |
| Results | `/results` | Keyword, From Date, To Date, Clear All, pagination, past tournament and league cards. |
| Tournament software | `/create` | Long-form product page: registration/payments, partner finding, brackets, court assignment, live results, Basic vs Premium fees, FAQ. |
| League software | `/pickleball-league-software` | Formats, recurring sessions, registration, public results, per-player-per-session pricing explanation. |
| Organizer guide | `/guides/how-to-run-a-pickleball-tournament` | Long-form guide and checklist. |
| Other marketing | `/pickleball-instant-replay`, `/compare/pickleballtournaments`, `/whats-new`, `/pickleball-tournaments/{location}` | Feature, comparison, changelog and location landing pages. |
| About / legal | `/about`, `/privacy` | Product description, support email, combined privacy/terms. |
| Auth | `/login`, `/signup` | Split marketing panel and form. Sign in: email, password, forgot password. Sign up: name, email, username, optional address/phone, marketing preferences, gender, date of birth, password and confirmation, 13+ terms consent. |
| Create club / wizard | `/clubs/create`, `/create/wizard` | Redirects to account/sign-in. Wizard copy describes club → card → optional bank → tournament. |
| Rankings | `/rankings` | Returned 404. Ratings are exposed through club leaderboards and member tables. |

### Design language observed

- Deep forest-green navigation and hero surfaces, lime accent, warm off-white content background, white cards.
- Display sans typography (Archivo family in the reference), uppercase micro-labels, strong numeric/date hierarchy.
- Pill navigation with a centered link group; lime pill primary buttons; dark secondary buttons.
- Filter bars with dividers between keyword/location/date fields.
- Repeated event cards with a strong title, muted location line, bold date line and price/status at the bottom.
- Compact facts rows (When / Where / Contact / Play) and tabbed profiles.
- Mobile bottom navigation and stacked layouts are part of the public experience.

### Limits of the audit

- Signed-in organizer tools (brackets, court queue, payment ledgers, registration management, staff permissions, payouts) and player account pages could not be inspected without credentials. Their existence is evidenced by marketing copy and release notes, not by direct inspection.
- Exact fonts, spacing tokens and hover/focus details were not reliably extractable from text-rendered pages; the palette and type direction were inferred from the public stylesheet.
- The live registration flow, league tab contents, ranking route and leaderboard data did not resolve in the public audit. No implementation detail is claimed for those areas.
- Reference research informs structure and quality only. ThirdShot uses original branding, copy, colors, components and code.

## 2. ThirdShot route map

### Public

- `/` — homepage with search, featured tournament, upcoming events, leagues, clubs and organizer CTA
- `/tournaments` — searchable directory with upcoming/past/all views, location and date filters
- `/tournaments/[slug]` — tournament overview, divisions, fees, registration call to action
- `/tournaments/[slug]/players` — registered players and teams
- `/tournaments/[slug]/brackets` — public brackets, pools, round-robin tables and results
- `/tournaments/[slug]/register` — authenticated registration and checkout entry, with the waiver step when the event requires it
- `/leagues` — searchable league directory with format, location and date filters
- `/leagues/[slug]` — tabs for overview, schedule, standings, teams and player stats
- `/leagues/[slug]/register` — authenticated league registration, with the waiver step when the event requires it
- `/clubs` — club directory with search, state filter and sorting
- `/clubs/[slug]` — tabs for overview, tournaments, leagues, events and members
- `/events/[id]` — club event detail and registration
- `/players/[username]` — public player profile, ratings, history and stats
- `/rankings` — doubles/singles rankings, global or by club, with win data
- `/waivers/sign?type=…&id=…` — signed-in page to read and sign the club waiver for one tournament, league or club event (linked from notifications, the My pages and the event pages)
- `/results` — completed tournament and league archive with keyword/date filters
- `/pricing`, `/about`, `/contact`, `/privacy`, `/terms`

### Authentication

- `/login`, `/signup`
- Session cookie `ts_session`; passwords hashed with bcrypt; server-side session records; route guards in layouts and actions.

### Player account

- `/dashboard` — upcoming events, next matches, results, notifications, suggested events
- `/waivers/sign` — read and sign the club waiver for one event; shows the signed record once signed
- `/receipts/[paymentId]` — itemized receipt for one payment: entry, discount with code, card fee, paid/refunded/balance due, policy text accepted, waiver record; print or save as PDF; Download PDF (made on the server at `/api/receipts/[paymentId]/pdf`)
- `/profile` — profile, photo upload, DUPR fields, skill, bio, partner preference
- `/my-tournaments` — registrations, payment status, check-in state
- `/my-leagues` — league registrations, teams and standings
- `/my-matches` — upcoming and completed matches
- `/notifications` — list, mark read, mark all read
- `/settings` — account details, email/SMS preferences, password change

### Management

- `/manage` — role-aware workspace overview
- `/manage/tournaments` — tournaments for clubs the user can manage
- `/manage/tournaments/new` — create tournament
- `/manage/tournaments/[id]` — edit details (including pass-card-fees switch), change status, division summary, pricing card for price tiers and discount codes
- `/manage/tournaments/[id]/registrations` — registrations, payments, check-in, waitlist, cancel/refund, manual entry
- `/manage/tournaments/[id]/divisions` — division CRUD and open/close
- `/manage/tournaments/[id]/teams` — team names, seeds, partners, withdrawals
- `/manage/tournaments/[id]/schedule` — matches, court/time assignment, manual match creation, draw controls
- `/manage/tournaments/[id]/brackets` — visual brackets, generate draws, score links
- `/manage/tournaments/[id]/results` — computed final standings, publish/complete
- `/manage/tournaments/[id]/dupr` — DUPR results (shown when DUPR is on): per-match status and reason, send, update in DUPR, retry, send all eligible, remove
- `/manage/leagues` — leagues for managed clubs
- `/manage/leagues/new` — create league
- `/manage/leagues/[id]` — edit league (including pass-card-fees switch), divisions, status, pricing card for price tiers and discount codes
- `/manage/leagues/[id]/registrations` — league registration and payments
- `/manage/leagues/[id]/teams` — team management
- `/manage/leagues/[id]/sessions` — session CRUD
- `/manage/leagues/[id]/schedule` — generate schedule, assign courts/times, add matches, scoring links
- `/manage/leagues/[id]/standings` — computed standings and player stats, complete league
- `/manage/leagues/[id]/dupr` — DUPR results for the league (shown when DUPR is on)
- `/manage/clubs` — managed clubs and create action
- `/manage/clubs/new` — create a club (creator becomes owner)
- `/manage/club` — active managed club overview (switch via cookie if multiple)
- `/manage/club/members`, `/manage/club/staff`, `/manage/club/courts`, `/manage/club/events`, `/manage/club/settings` (club waiver text with versions, on/off switch and recent signatures)
- `/manage/matches/[id]` — assign court/time, start, validate and save scores; bracket progression

### Platform administration

- `/admin` — analytics
- `/admin/users`, `/admin/clubs`, `/admin/tournaments`, `/admin/leagues`, `/admin/subscriptions`, `/admin/messages`, `/admin/dupr` (DUPR setup: webhook registration, connected players, submission counts)

### Checkout and APIs

- `/checkout/[paymentId]`, `/checkout/success`
- `/api/webhooks/stripe`, `/api/health`, `/api/dupr/webhook` (DUPR rating events), `/api/dupr/sso` (saves a DUPR sign-in)

## 3. Feature breakdown by role

### Visitor

Search and filter tournaments, leagues, clubs and results; view tournament details, registered teams, public brackets and standings; view league schedules/standings/rosters/stats; view club tabs and events; view player profiles and rankings; read pricing/about/contact; submit a contact message.

### Player

Register and sign in; edit profile and upload a photo; set DUPR/skill/partner fields; register a singles entry, a doubles team, or a solo doubles entry looking for a partner; pay registration or subscription fees; see registration/payment state; view upcoming matches, results, standings and history; receive in-app notifications; see the current price tier (early-bird prices end at a set time); apply a discount code with the total updating before payment; pay the card processing fee when the organizer passes it on; open an itemized receipt for any payment (discount, card fee, amounts paid and refunded, balance due, the policy text accepted and the waiver signed) and print or save it as PDF; pay a pending balance from the receipt or from the public tournament, league or club event page (with the payment breakdown shown next to the Pay balance button); see the discount on payment lines in My tournaments and My leagues; register for club events; read and sign the club liability waiver with a typed full name when an event asks for it (players under 18 add a parent or guardian name and email); see "Waiver signed" or a "Sign waiver" button on My tournaments and My leagues; change account settings and password.

### Tournament director (club staff with `canManageTournaments`)

Create and edit tournaments; turn the club waiver on or off for each tournament; add dated price tiers and discount codes on the tournament overview page; choose whether players pay the card processing fee (2.9% + $0.30); see the price, discount and card fee on each entry at checkout and on each payment record, with a receipt link; publish/close registration; CRUD divisions with category, gender, skill/age bounds, team size, cap, fee, best-of and scoring rules; view and manage registrations, waitlist, check-in, payments and refunds; see which team members have signed the waiver and who is pending; manage teams and partners; generate single-elimination, double-elimination, round-robin and pool-play draws; generate playoffs from pool play; assign courts/times; create matches; enter validated scores; automatic bracket and bye progression; auto-promote waitlist; compute standings/placements; complete and publish results.

### League director (club staff with `canManageLeagues`)

Create leagues and divisions; turn the club waiver on or off for each league; add dated price tiers and discount codes on the league overview page; choose whether players pay the card processing fee (2.9% + $0.30); set format, rules, fee and dates; manage registrations, see waiver signed/pending status per team, and see the discount on each payment record with a receipt link; manage teams; create sessions; generate round-robin schedules with sessions; assign courts/times; create matches; enter scores; compute standings and player stats; complete league and retain history.

### Club administrator (owner/admin, optionally with granular staff permissions)

Edit club profile; write and version the club liability waiver (title, text, on/off) and view recent signatures; manage courts; manage members and staff; grant/revoke permissions; view club dashboard; manage club events (including the per-event waiver switch) and event registrations; host tournaments and leagues; manage subscription plan.

### Platform administrator

Everything above, plus user activation and role changes, all clubs, all tournaments and leagues, subscription overview, platform revenue/analytics, and contact message handling.

## 4. Database schema

See `prisma/schema.prisma` for the executable schema. Core relationships:

- **User 1–1 PlayerProfile**; **User 1–N Session, Notification, Payment, WaiverSignature**
- **Club 1–1 Waiver**; **Waiver 1–N WaiverVersion** (title and text per version; the current version number lives on Waiver); **Waiver 1–N WaiverSignature** (player, version, typed name, optional guardian name/email, event type and event id); **Tournament, League and ClubEvent** each carry `waiverRequired`; **Tournament and League** each carry `passFees` (add the card processing fee to the player's total) and own **PriceTier** rows (label, amount, end time; the earliest tier not yet ended is the current base fee) and **DiscountCode** rows (code, percent or fixed amount, use limit, end time, on/off, uses count)
- **User N–N Club** through **ClubMembership** (role + granular permission flags)
- **Club 1–N Court, ClubEvent, Tournament, League, Subscription**
- **ClubEvent 1–N ClubEventRegistration** (unique event/user), optional payment
- **Tournament 1–N Division, TournamentRegistration, Bracket, Match**
- **Division 1–N Team, Bracket, Match, TournamentRegistration**
- **Team 1–N TeamMember**; **Team 1–1 TournamentRegistration or LeagueRegistration**
- **League 1–N LeagueDivision, LeagueRegistration, LeagueSession, Match**
- **LeagueDivision 1–N Team, LeagueRegistration, Match**
- **LeagueSession 1–N Match**; **Court 1–N Match**
- **Bracket 1–N Match**; **Match 1–N MatchGame**; match self-relations for winner/loser progression (`nextMatch`, `loserNextMatch`)
- **Payment** links a user to an optional tournament registration, league registration, club event registration or subscription; it also stores the pricing breakdown: `subtotalCents`, `discountCents`, `discountCode`, `discountCodeId` (optional DiscountCode), `processingFeeCents`, `passFees`, and `policyText` with `policyAcceptedAt` (the exact rules and refund policy wording the payer accepted, saved at registration)
- **DuprConnection** (one per user: DUPR ID, encrypted access and refresh tokens with expiry, doubles and singles ratings, cached entitlements for up to 24 hours, webhook flag), **DuprMatchSubmission** (one per match: identifier, version, status, DUPR match code, last error, last request JSON) and **DuprSetting** (registered webhook URL and time); **Tournament** and **League** carry `duprSubmit` (off by default) and `duprMatchType` (`SIDEOUT` or `RALLY`); **User** has one optional DuprConnection and **Match** has one optional DuprMatchSubmission
- **Subscription** belongs to a club and keeps payment history
- **ContactMessage** stores contact form submissions

Totals: 39 tables. Pricing rules live in `src/lib/pricing.ts` (pure rules shared with the register form) and `src/lib/pricing-server.ts` (database quotes, discount use counting and release). Card processing fee is 2.9% + $0.30 of the entry price after discount. Policy wording lives in `src/lib/policies.ts`. Receipt loading and access rules live in `src/lib/receipts.ts`: the payer, a platform admin, or a manager of the event's club can open a receipt. Waiver rules live in `src/lib/waivers.ts`: a club waiver with per-event switch, versioned text, typed-name signatures, and a parent/guardian co-sign for players under 18. Monetary values are integer cents. Statuses are strings validated by server-side Zod schemas so the schema can move to PostgreSQL without enum migration.

## 5. Application architecture

- **Next.js 15 App Router + React 19 + TypeScript**, server components for data reads, server actions for mutations, route handlers for Stripe webhook and health.
- **Prisma 6 + SQLite** (`prisma/dev.db`) for persistent storage. Seed data lives in `prisma/seed.ts`.
- **Auth**: bcrypt password hashes, random 256-bit session tokens stored hashed in `Session`, HttpOnly/SameSite=Lax cookie, 30-day expiry, cookie-presence middleware plus authoritative server checks.
- **RBAC**: central helpers in `src/lib/auth.ts` and `src/lib/rbac.ts`; layout guards plus per-action guards. UI visibility is never the security boundary.
- **Domain logic**: `src/lib/draws.ts` for bracket/RR/pool plans and persistence; `src/lib/matches.ts` for score validation, bracket progression, standings, player stats and placements; `src/lib/payments.ts` for demo/Stripe checkout and fulfillment.
- **Validation**: Zod schemas in server actions and shared score rules; database constraints as a second layer.
- **Design system**: custom CSS tokens and components in `src/app/globals.css` and `src/components/ui.tsx`; fonts Bricolage Grotesque and DM Sans, self-hosted.
- **Payments**: demo mode is the default and is labelled in the UI. When `PAYMENT_MODE=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `APP_URL` are set, checkout creates a Stripe Checkout Session and the signed webhook fulfils the same payment records.
- **File uploads**: avatar images are validated by type/size and saved under `public/uploads/avatars` with randomized names.

## 6. Phased development plan

1. **Phase 1 — Foundation**: reference audit, route map, design tokens, component primitives, database schema, auth, RBAC, seed data.
2. **Phase 2 — Public site and player accounts**: discovery filters, detail pages, rankings, results, pricing/about/contact, signup/login, dashboard, profile, history, notifications, settings.
3. **Phase 3 — Tournaments**: create/edit, divisions, registration plus waitlist/payments, teams, draw generation, brackets, scheduling, scoring, results.
4. **Phase 4 — Leagues**: league/division/session/team/registration management, schedule generation, courts, scoring, standings, player stats, history.
5. **Phase 5 — Clubs and administration**: club workspace, courts, staff permissions, members, events, platform admin dashboards, analytics.
6. **Phase 6 — Payments, notifications, verification**: demo/Stripe checkout structure, webhook, notification flows, seed checks, typecheck, production build, smoke checks of key flows.

## 7. CourtCut gap list and backlog (December 2026)

What CourtCut has that ThirdShot did not have, in priority order. Replays are left out on purpose. Status as of 26 December 2026.

1. **DUPR link** — check team average DUPR at sign-up, lock a player's rating at entry, send results to DUPR when an event ends. *Status: integration built (29 December 2026). UAT keys received; the live UAT test waits for the keys in the site environment. Migration `20261229020000_dupr_integration` adds `DuprConnection`, `DuprMatchSubmission`, `DuprSetting`, and `duprSubmit` / `duprMatchType` on tournaments and leagues. Players connect a DUPR account by DUPR sign-in (SSO iframe) on Profile. Tokens are stored encrypted and refreshed; ratings update through the DUPR webhook (`/api/dupr/webhook`); the official rating shows on Profile and on public player profiles. The typed DUPR ID field is removed and the manual numbers are labelled club ratings. Organizers turn on "Send results to DUPR" per tournament or league. Completed singles and doubles matches go to DUPR when a score is saved. The DUPR tab lists each match with its status, reason or last error, and has send, update in DUPR, retry, send all eligible and remove actions. Each event switch is off by default. DUPR stays off unless `DUPR_ENABLED=true` plus the client key and secret are set, and the demo site never calls DUPR. Platform admins register the rating webhook and request fresh ratings at `/admin/dupr`. Rules live in `src/lib/dupr.ts` (pure, tested in `tests/dupr.test.ts`, 32 tests) and `src/lib/dupr-server.ts`. Not tested yet against the live UAT API. Not built: DUPR+ only (premium) events, DUPR club (`CLUB`) submissions, bulk upload, team tie matches, and using official DUPR ratings for rankings and division checks. See `docs/DUPR_INTEGRATION_PLAN.md` and `docs/DUPR_COMPLIANCE.md`.*
2. **Email and SMS messages** — court calls, players with a balance due, waitlist and division updates, league night updates. ThirdShot has in-app notices only. *Status: started (28 December 2026). Email uses Resend (free plan, no SDK; batch API in `src/lib/email.ts`). The first email is the Event Planner start-time notice: each notice also goes by email when the player has an email address; players with no email address get the in-app notice only; the result shows sent, failed and skipped counts. Needs `RESEND_API_KEY` and optionally `EMAIL_FROM`; without the key, email is off and the in-app notices still go out. Not built yet: email for the other notices, every SMS, and the daily send cap.*
3. **Discounts and price tiers** — early-bird prices with an end time, discount codes, refund rules in tiers, and the choice to pass card fees to players. *Status: done (price tiers, discount codes, fee pass-through, and refund rules in tiers built and tested). Each price tier has a refund percent (0–100) for a cancel while it is the current price. The last tier's rule continues after it ends; events with no tiers refund in full. The rule sets the default refund when an organizer cancels a paid entry (the organizer can untick it to keep the payment). Rules show on the registration page, the receipt (saved with the payment) and the organizer pricing card. Part refunds are stored on the payment (`refundedCents`, `refundPercent`). Tested in demo payment mode only.*
4. **Receipts and balances** — itemized receipt with card, policies accepted and refunds, a PDF file, and a "Pay balance" button on event pages. *Status: done (receipt page with policies, waiver, refunds and balance due; print/save as PDF through the browser, a downloadable HTML receipt file, and a server-made PDF file at `/api/receipts/[paymentId]/pdf` for card and demo payments; Pay balance button on My tournaments, My leagues, the receipt and the public tournament, league and club event pages; Stripe emails an official receipt to card payers at checkout. That email applies in live Stripe mode only, not in demo mode. Stripe test mode does not email customers automatically). The PDF is made on demand from the payment record with the free `pdfkit` library and embeds the free Noto Sans SC font (SIL Open Font License), so names and policy text in Latin, Cyrillic and Chinese scripts show correctly. There are no part payments: balance due is the full entry total or zero.*
5. **League formats** — rotating doubles with ladder points, King of the Hill, singles, custom formats. ThirdShot leagues are fixed teams and round robin only. *Status: phase 1 done (26 December 2026). The league format list now offers only the two formats that work: Fixed-team league and Singles league. Older leagues stored as ROUND_ROBIN or INTER_CLUB display as the matching live format. A singles league uses 1-player teams; the division form locks team size to 1, and the team form locks it to 2–4. No schema change was needed. Phase 2 done (26 December 2026): each division can turn on finals (off, top 2 final, or top 4 semifinals + final) and an optional bronze match for top 4. The finals bracket is made from the final round-robin table once every round-robin match has a final score. Semifinal winners meet in the final; semifinal losers meet in the bronze match. Playoff matches do not count in the round-robin table. The division champion, runner-up and bronze winner show on the public league page (Overview, Standings and Schedule tabs) and in Manage → Standings. Playoff brackets can be reset while no playoff match has started. Tested in demo with top 4 + bronze and top 2 divisions. Phase 3 done (26 December 2026): team ties with several games. Each division can set Standard match, Custom team tie (1, 3, 5 or 7 doubles games per tie; the organizer picks both pairs for each game) or MiLP v4 preset (4-player teams with two men and two women; Women's doubles, Men's doubles, Mixed doubles 1 and 2, each to 11 win by 2; a DreamBreaker singles relay to 21 win by 2 decides a 2–2 split). MiLP v4 checks the genders in every lineup and needs 4-player teams. The organizer sets lineups and scores on the manage match page; lineups can be saved before the scores. The winner is the team with more game wins (or the DreamBreaker winner at 2–2). Tie scores mirror into match games, so standings, points and player stats include ties. Tie divisions show a Games column and order by match wins, head-to-head, games won, point differential, points scored, seed, name. Reopening a tie clears its scores and keeps the lineups. Tested in demo with a custom 3-game division (4 teams) and a MiLP v4 division (2 teams: 2–2 DreamBreaker path, 3–1 path, top 2 final, reopen, standings and 390px mobile width). Phase 4 done (26 December 2026): rating divisions. Each league division can set an optional minimum and maximum team rating (1.50–8.00). The range checks the average rating of the full roster: doubles rating for fixed-team leagues, singles rating for singles leagues, with a fallback to the other rating when the main one is missing. The range is checked at league self-registration (a solo entry needs a rating; a team with a partner is checked at once), at organizer manual league entries, and when an organizer adds the last player to complete a roster (each added player needs a rating, and the full roster average must fit). A division range change is blocked when a full existing team falls outside it. The range shows on the division form and card, the public league page, the register page and the manage teams page; team averages show on the public Teams tab and the manage teams page with an out-of-range mark. Tested in demo with a rated doubles division (3.25–4.00) and an open division: out-of-range partner, out-of-range roster completion, missing rating at registration and at roster add, blocked range change, range change and revert, public and manage displays. Phase 5 done (26 December 2026): inter-club leagues. New live format Inter-club league: teams apply from the register page with a home club (the captain must be an active member of that club), captain and partner; the organizer who creates the league is the commissioner. An application stays Applied until the commissioner approves it (capacity check; a free league confirms at once, a paid league sends a checkout link) or declines it (the team is withdrawn); captains and the commissioner get notices. Each club with a confirmed team gets a dashboard under the new Clubs tab with its teams, division table, rosters and fixtures. Substitutes can come from any club; the organizer adds or removes them on the manage Teams page, and they do not count toward team size, team rating, standings or stats. Existing INTER_CLUB leagues without home clubs keep working and show an empty Clubs tab. Tested in demo with a two-team inter-club division: club membership check, four applications, two approvals, capacity block, two declines, schedule generation, Clubs tab, club dashboards (one empty), unknown club 404, add and remove a substitute, public and manage pages, 375px mobile width. Next phases: drop-in sign-up, individual formats (rotating doubles, custom doubles, King of the Hill).*
6. **Season vs. night sign-up** — pay for the whole season or pick nights, full-season discount, substitutes and drop-in fees. *Status: done (28 December 2026). A league can turn on single-night sign-ups and set a drop-in fee per night (`nightSignupEnabled`, `dropInFeeCents`) in the league details; not available for inter-club leagues. The register page then offers two choices: whole season (the existing team entry with price tiers and discount codes) or single nights (pick nights from the open sessions; the total is the drop-in fee per night, plus the card processing fee when the club passes it on; no discount codes on single nights). The full-season discount shows as the saving of the season price against every night at the drop-in fee (for example "Save $25 (25%) vs 5 drop-in nights") on the league page and the register page. Single-night sign-ups live in `LeagueNightSignup` with one `LeagueNightPick` per night: one sign-up per player and division, and a whole-season entry in the same division blocks it. Payment uses purpose `LEAGUE_NIGHT` and `Payment.leagueNightSignupId`; demo checkout, Stripe checkout, receipts, the checkout and success pages, and My leagues all handle it, and a cancelled unpaid checkout cancels the sign-up. A sign-up keeps its payment history, so a player can sign up again after a cancel; the newest payment is the current one. Substitutes: `LeagueSessionSub` stores one substitute per team per night. Manage → League → Sessions shows the drop-in players signed up for each night and adds or removes a substitute by username or email (the substitute gets a notice); My leagues shows substitutes for your team. Manage → League → Registrations lists single-night sign-ups with nights, status and payment, and can cancel a sign-up with the same refund choice as a team entry: before the first picked night starts, the organizer can refund the payment in full (ticked by default) or untick the box to keep it; once the first picked night has started, no refund is due. An unpaid checkout is closed and its payment cancelled. A cancelled sign-up whose refund failed, or whose payment was kept, offers a refund button ("Retry refund" or "Refund … to the payer"); the player gets a notice when the sign-up is cancelled and when a refund is sent. The refund rule is in `nightSignupRefundPercent` (`src/lib/night-signup.ts`). Single-night sign-ups in a division with a rating range need a connected official DUPR rating (same rule as whole-season). In a singles division the player's own rating must be inside the range; in a team division the range stays on full-season team rosters, because a single-night player has no team at sign-up (the range is a team-average rule). The single-night form shows this rule. Tested with unit tests (`tests/night-signup.test.ts`, `tests/register-league-nights.test.ts`) and on the demo site.*
7. **Register more than one thing at once** — several divisions in one checkout, register a family member, pay a partner's fee. *Status: not started.*
8. **Looking-for-partner board** — post rating, side preference and a message; others message back. ThirdShot has only a "looking for partner" flag on an entry. *Status: not started.*
9. **Match-day console** — auto court assign for open courts, match queue across pools, live court timer, TV display, audio court calls, referee kiosk. ThirdShot assigns courts and times by hand. *Status: phase 1 done (28 December 2026). The Match day tab at `/manage/tournaments/[id]/console` (also linked from Overview and Schedule) shows the active courts with a live board, a court timer from `Match.startedAt` (migration `20261228030000_match_started_at`), a match queue across every division and pool (ready matches first; "waiting on players" when a player is in a live match), "Send to court" from the queue to an open court with guards (court active and from the club, no live match on that court, no player still playing, both teams set), and "Return to queue" for a live match. Reset timer: `startMatch` sets `startedAt`; reopening a match clears it. Sending a match to a court notifies the roster players on both teams with an in-app `MATCH` notice (court, teams and match, link `/my-matches`) and an email copy through Resend when it is set up; players without an email address are skipped and still get the in-app notice; the banner shows how many players were notified and the email sent, failed and skipped counts. A confirmation banner stays on the console after the match moves and after a refresh. Phase 2 done (28 December 2026): migration `20261228040000_console_auto_assign` adds `Tournament.autoAssign` and `Match.queueOrder`. Auto-assign on/off switch per tournament (on fills open courts at once), plus "Run auto-assign now"; while on, a final score fills the court that just freed. The plan fills open active courts in court name order with the first queue matches whose players are free (no player on two courts), and each match gets the same court call. Queue rows have up/down arrows that save the queue order; auto-assign and manual sends follow it. Phase 3 TV display done (28 December 2026): migration `20261228050000_console_tv_key` adds `Tournament.tvKey`. The console TV display card turns the keyed public page `/live/<key>` on and off, makes a new link, and copies the address. The page is read-only, needs no sign-in, says noindex, shows the active courts (live timer, teams, players) and the next 5 queue matches, and refreshes by itself every 5 seconds. Console TV mode at `/manage/tournaments/[id]/console/tv` shows the same board in full screen with no key. Tests in `tests/console.test.ts`. The match page **Start match** button sends the same court call when the match already has a court (tournament or league match), and its message shows the player count and email results (`tests/start-match-court-call.test.ts`). See `docs/MATCH_DAY_CONSOLE_PLAN.md`. Not built: audio court calls, referee kiosk, SMS court calls, and a league or club-wide console.*
10. **Organizer dashboards** — financial (revenue, refunds, fees, payouts, spreadsheet export), marketing (views, sign-ups, what to push next) and a player feedback survey. *Status: done (29 December 2026). Owners and admins get a Dashboards item in Manage with three tabs. Migration `20261229010000_organizer_dashboards` adds `EventFeedback` and `EventView`. **Financial** (`/manage/dashboards`): period picker (30 days, 90 days, this year, all time), net after refunds, collected, refunds, card fees passed to players, discounts, six-month net bars, net by payment type, and the payment ledger with links to players and receipts. Export spreadsheet (CSV) at `/api/manage/finance/export?period=…` writes one row per payment with the money in plain dollars and a totals row; only the club's owners and admins can download it. Refunds count in the period of the original payment. Bank payouts are not tracked: the page says so and points to the export, with no fake payout numbers. **Marketing** (`/manage/dashboards/marketing`): public page views for 30 days, new sign-ups for 30 days, views-to-sign-ups conversion (shown once an event page has 30 views), fill rate per open or running event, and a rule-based "What to push next" list (act-now open spots within 14 days of the start, waitlists, many views with few sign-ups, pages with no views, missing feedback, low ratings). Views come from a small beacon on the public tournament and league pages (`/api/track/view`); one view counts per visitor per UTC day from 29 December 2026, with no cookies and only a daily salted hash of the IP address and browser string, never the raw IP. **Player feedback** (`/manage/dashboards/feedback`): average rating, 4–5 star share, responses, star split, comments with player and event, and completed tournaments with no feedback. Players who entered a tournament (captain or partner) get a "Leave feedback" button on their past entry in My tournaments once the tournament is COMPLETED; the page `/tournaments/[slug]/feedback` takes 1–5 stars and an optional comment up to 1,000 characters, one answer per player that they can update. Leagues and club events have no feedback yet; night sign-up views are not tracked. Tests in `tests/dashboards.test.ts`.*
11. **Event Planner** (was called "Prep wizard" until 30 December 2026) — finds incomplete teams, unpaid balances and court conflicts, and estimates start and finish times for the day. *Status: phase 1 done (28 December 2026). The wizard at `/manage/tournaments/[id]/prep` has the 12-step rail. Steps 1–6 (Welcome, Unpaid Balances, Incomplete Teams, Rating Check, Age Check, Field Size) and 11 (Max Teams) work with current data and no schema change; the Overview and Schedule pages link to it. Phase 2 done (28 December 2026): migration `20261228020000_prep_wizard_times` adds three nullable fields (`Tournament.dayStart`, `Division.startTime`, `Division.matchMinutes`). The Simulator saves day start, division start time and minutes per match, and builds a slot plan for a day from the day, ticked courts and teams per division chosen in the page link; nothing is saved to the draw. Timeline shows court rows against time with coloured blocks, a day picker and the estimate footnote. Player Conflicts flags a player in two matches at once, or back to back with no rest, across the simulated slots and every tournament or league match already scheduled at the club that day. Start Times lists Start, Est. end, Division, Registered teams, Simulated teams, Matches and Length. Phase 3 done (28 December 2026): the Timeline has Export PDF (a landscape PDF of the day: court grid, legend, start-times table and the estimate footnote) and Open Full-Page Timeline (the same grid without the step rail). Step 12 Notify Participants lists each division's planned start and the players to notify, then sends one in-app notice per player per division with that division's planned start time and a link to the public tournament page. Each notice also goes by email through Resend when the player has an email address; the result shows sent, failed and skipped counts (see backlog item 2). SMS is not built. Tests in `tests/prep-sim.test.ts`, `tests/prep-timeline-pdf.test.ts` and `tests/prep-email.test.ts`. Renamed to Event Planner on 30 December 2026: only user-facing text and docs changed; code names (`PrepWizard`, `/prep` routes, file names) and the PDF file name keep "prep". The rename was checked live in a real browser on 30 December 2026: the Overview button, Schedule button, console link, page title, step rail label, timeline back link and PDF header and footer. Limit: the UAT club has 0 courts, so the timeline and PDF showed the empty state (no court rows; no Export PDF or Full-Page button on the timeline step) and only one PDF page was seen. Details in `docs/DUPR_COMPLIANCE.md` section 6. See `docs/PREP_WIZARD_PLAN.md`.*
12. **Tournament series** — points across several events and free places in a finals event for division leaders. *Status: partly done. The Share button on tournament, league, event, club and result pages (device share sheet on phones and tablets, QR and copy-link panel elsewhere) and the club calendar subscribe link (`/api/clubs/[slug]/calendar.ics`, webcal link on iPhone and iPad) are done. Not started: series points, standings across several events, and free places in a finals event. The other extras once listed here are tracked in item 14: the club About page and the prize list are done, and branded podium photos are left.*

13. **Inter-club leagues** — several clubs in one season, a commissioner, each club's own dashboard, teams apply, substitutes from other clubs. *Status: done (26 December 2026). See item 5, Phase 5: teams apply with a home club, the league creator is the commissioner, each club has a dashboard under the Clubs tab, and substitutes can come from other clubs.*
14. **Club page extras and small touches** — club About page with photos, hours, parking and directions; branded podium photos; prize list by division and place; a calendar subscribe link; a "Share this screen" button. *Status: mostly done. Done: the calendar subscribe link; the "Share this screen" button; the club About page with a gallery of up to 8 photos stored in S3/R2, opening hours, parking and directions, and an edit form with a photo gallery editor in Manage → Club settings; and the prize list by division and place, with an editor in Manage → Tournament → Overview (1st, 2nd and 3rd per division, saved together) and a grouped list under "Prizes & awards" on the public tournament page. Left: branded podium photos.*
15. **Shared filter bar** — one filter bar for every list page, with a "Clear" button, result counts and filters that apply as soon as a dropdown changes. ThirdShot copied the same filter form into 15 pages, so layout fixes were repeated by hand. *Status: done (26 December 2026). `src/components/FilterBar.tsx` is the one filter bar for all 15 list pages: the 4 manage list pages, the 5 admin list pages, and the 6 public pages (home search, leagues, tournaments, clubs, rankings, results). It takes search, select, date, location and static fields, hidden values, and picks the column layout from the field count. Dropdowns apply as soon as they change; text search and the date and location pickers apply with the button or Enter (plain GET forms). A "Clear" link shows in the bar only when a filter is set, and a short result count (e.g. "Showing 2 of 4 leagues." or "3 leagues match your filters.") shows under the bar while a filter is set. The old per-page "Clear filters" links were removed from the public pages.*
