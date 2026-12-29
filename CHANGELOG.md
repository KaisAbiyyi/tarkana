# Changelog

All notable changes to Tarkana are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Accepting a duel opens the first question; a reload or later visit still asks before resuming. Refs #117.
- Rating change on the result and history pages shows what really happened at the floor of zero. Refs #117.
- Guest texts no longer promise a rating for claimed results, the Daily leaderboard tab is fully translated, and the choice stays locked until a failed submit is resent. Refs #117.
- A round no longer gets stuck when the reply to a submitted answer is lost: resubmitting returns the stored outcome, and a fully answered round is finished when the player returns to `/challenge` or `/daily`. Refs #116.

### Changed

- Branded HTML templates for the confirm sign up and reset password emails, kept in `supabase/templates/`. They must be pasted into the Supabase dashboard after deployment. Refs #76.
- No emoji anywhere: symbols are drawn icons, translated messages and shared text are plain words, and a test keeps it that way. Refs #69.

### Added

- Password recovery on the web (forgot-password and new-password pages) and an `/auth/confirm` page for emailed token-hash and PKCE links. Dashboard setup: `docs/AUTH-EMAIL-SETUP.md`. Resetting a password signs out the account's other sessions, including Android. Refs #76.
- Daily share grid: an official daily's share dialog draws a spoiler-free grid (fast, slower, missed; told apart by shape as well as colour) and copies the daily number, score, streak, today's percentile for ranked players and the share link, built server-side by `POST /api/share/daily-text`. The share card image shows the same grid, and native share attaches the card where the browser can share files. Refs #69.
- Database access rules are tracked in migrations (`drizzle/0015_access_rules.sql`), with a read-only comparison query and rollback notes. Not applied to production automatically.
- P1: Daily streak web UI: header flame indicator, dashboard Daily Challenge card with UTC reset countdown, and streak feedback on the daily result (additive `dailyStreak` field on the finish result).
- P1: Daily Challenge history calendar on the daily page (accuracy tiers, freeze-covered days, month navigation), served by the additive `GET /api/challenge/daily/calendar?month=YYYY-MM`.
- P1: Daily streak backend (ADR-0005). `GET /api/challenge/daily/status` now returns a server-derived `streak` (current/longest, auto-applied freezes earned every 7 days up to 2, UTC day boundary). Server-only `daily_streak_updated` analytics event on daily completion.
- P0: Web CI and Android CI workflows with automated linting, tests, and build gates.
- P0: Automated GitHub CodeQL static analysis scanning.
- P0: Automated Dependabot configuration for npm and GitHub Actions.
- P0: Structured request logging with correlation ID (x-request-id) tracking.
- P0: Dedicated /api/health uptime and database connectivity probe.
- P0: Sliding window rate limiting on abuse-sensitive challenge endpoints.
- P0: Idempotent session replay handling and challenge completion verification tests.
- P0: Standard repository governance: SECURITY.md, CONTRIBUTING.md, .env.example, and MIT LICENSE.

### Fixed

- Email signup no longer reveals whether an address is already registered, no longer records `signup_completed` for a repeated signup, sends `emailRedirectTo`, and keeps `claimSession` when the form is submitted. Signup and recovery emails are rate limited. Refs #76.
- Share and duel card images now draw their text on Vercel, which has no system fonts: the renderer ships DejaVu Sans Bold and loads only that. Refs #69.
- The production migration runner now fails when migrations are requested without a
  database connection string, instead of reporting success. It reports the recorded
  migrations before and after, fails if the history does not cover the repository
  journal, and keeps credentials out of its error messages. The workflow checks for
  a connection secret first, and its `staging` choice, which had no matching
  environment, was removed. Refs #110.
- Result page: the share button, its loading state and the score label are now
  translated, the page no longer scrolls sideways at 320 px in any language, the
  share dialog's social buttons have readable contrast, and a failed share link
  shows a message and can be retried. Refs #107. (#107)
- The share dialog, including the copied result text, and the duel buttons on the
  result page are translated in all 12 languages. When a duel link cannot be
  created, both places now say so and let the player retry. Refs #104. (#104)
- The duel page (invitation, rules, sharing, revoking, head-to-head comparison,
  standings, page title and description) is now translated in all 12 languages,
  and fits a 320 px screen, including right-to-left Arabic. Refs #104. (#104)
- Duel participants now read prompts, option text and explanations in their own language during play, on resume and in the result review, whatever language the duel was created in. The stored snapshot, submitted values and scoring are unchanged, and no schema change is needed. (#104)
- The `/daily` page is now translated in all 12 languages, including the start button, the attempt states and the information cards. (#104)
- Guests on one network (a classroom or office) no longer share one request quota: each guest now has their own per-minute limit on the game endpoints, with a higher per-address ceiling across all guests. Signed-in limits are unchanged.
- Daily Challenge prompts, options and explanations are now shown in the player's language during play, on resume and in the result review. The stored snapshot, option order, submitted values and scoring are unchanged; active and review questions gain an additive `choiceLabels` field where option text differs. Text that does not match a current question template is shown as stored (English). (#98)
- Duel memory questions now show the timed reveal and then hide it, like a normal round. Duel snapshots keep only the two presentation fields (`memorize`, `revealSeconds`); duels created earlier still load, without a reveal. (#97)

- The header stays on one row at tablet and desktop widths in every language: navigation moves behind the menu button where it does not fit (below 1280px signed out and signed in, 1440px for admins, 1100px on public pages), and `/daily` no longer scrolls sideways at 320px in Russian.
- Result review draws symbol-pattern prompts as labelled shape tiles instead of raw tokens, names the shapes in alternating-symbol explanations, and translates stored English number prompts. Chinese and Japanese symbol prompts now render as shapes in the arena too.
- A question whose timer runs out with nothing selected is now recorded as unanswered (score 0) and the round continues, instead of the submission being rejected. `POST /api/challenge/submit` accepts `selectedAnswer: null` for this and returns `409 time_not_elapsed` while the server clock is still within the limit. A failed submit or finish request now shows an error and can be retried.
- The declared fonts (Bricolage Grotesque and IBM Plex Sans) are now self-hosted and actually load; the Google Fonts stylesheet was blocked by the Content Security Policy.
- Memory questions now draw every shape (triangle, hexagon, pentagon and octagon included), show sequence answers and the missing-element sequence as shapes, and name shapes in your language for screen readers.
- Starting the Daily Challenge now opens the first question directly instead of the unfinished-session dialog; the dialog still appears when you return to an unfinished session.
- Leaving an unfinished Daily Challenge now warns that discarding it uses up the day’s only attempt and asks for confirmation; a failed discard keeps the dialog open with an error, and the dialog is translated in all locales.

### Changed

- Run Vercel functions in Singapore (`sin1`), next to the database, instead of the default US East region.
- Restrict the active question and result review payloads to the fields clients need.
- Decoupled database migration execution from application build (
  pm run build now runs ite build cleanly). Added explicit
  pm run db:migrate:prod.
- Standardized package management on
  pm and removed duplicate un.lock.
- Removed duplicate Copilot instruction files.

## [0.1.0-beta.2] - 2026-06-20

- Ranked logic challenge engine with multi-mode puzzles (Number Sequence, Symbol Pattern, Mini Deduction, Memory Pattern).
- SvelteKit web client and Java Android player application.
- Supabase auth integration with Google provider.
- Drizzle ORM schema and migrations.
