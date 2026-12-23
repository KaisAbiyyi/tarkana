# Tarkana Incident Runbook

## Overview

This runbook outlines operational procedures and recovery steps for common production incidents affecting the Tarkana Web and Android platforms.

---

## 1. Severity Levels & Escalation

| Severity | Definition | Target Response | Notification Channel |
|---|---|---|---|
| **SEV-1** | Core challenge flow broken (cannot start, submit, or finish), auth down, data corruption. | < 15 minutes | Lead Engineer, Security Team |
| **SEV-2** | Non-critical feature down (leaderboard, history view, avatar upload), intermittent timeouts. | < 1 hour | On-call Engineer |
| **SEV-3** | Minor visual glitch, isolated client-side errors, non-blocking bug. | Next business day | Engineering backlog |

---

## 2. Health Monitoring & Triage

### Health Endpoint
- **URL**: `GET /api/health`
- **Expected Status**: `200 OK`
- **Response Format**:
  ```json
  {
    "status": "ok",
    "database": "reachable",
    "version": "0.1.0-beta.2",
    "timestamp": "2026-09-20T12:00:00.000Z"
  }
  ```
- **If 503 is returned**: The backend could not complete its `SELECT 1` PostgreSQL query. The response contains `status: error` and `database: unreachable`.

### Production health probes and alerts

The `Tarkana Production Health` workflow in `.github/workflows/keepalive.yml` probes both production URLs every 15 minutes on the default branch and also accepts manual runs. GitHub may delay scheduled runs. Check Actions for the most recent completed run when investigating missing samples.

GitHub disables schedules in public repositories after 60 days of inactivity. If runs stop, check that the workflow is enabled. An Actions setup failure can also end a run before there is a probe result or an incident issue. [GitHub Actions schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

| Target | Healthy response |
| --- | --- |
| `https://tarkana.vercel.app/api/health` | HTTP 200, `status: ok`, `database: reachable` |
| `https://nlhqorniufcdbyzuoqgq.supabase.co/functions/v1/health-check` | HTTP 200, `status: ok` |

Each target has an eight-second timeout and one retry after a one-second delay. The workflow logs the final HTTP status, elapsed time for the final attempt, outcome and a valid correlation ID when present. Probe output excludes response bodies and exception details.

- **Real failure.** The alert job opens a `Tarkana production health probe failure` GitHub issue on the default branch. Subsequent failed runs leave the existing bot-owned open incident in place. Keep the incident open while investigating and close it after a successful live rerun and review. Watch **Issues** on the repository to receive GitHub notifications.
- **Synthetic verification.** In Actions, select `Tarkana Production Health`, choose a ref containing the workflow, and run with `synthetic_failure` enabled. It substitutes a 503 response for the web probe without making requests to production. The run is expected to report failure. Verify that its alert job succeeds and links to a GitHub issue titled `[Synthetic] Tarkana health probe failure`. The job closes the synthetic issue after creating it. Record the issue URL, run URL, ref and commit. A failed probe alone is insufficient proof of delivery.

### Challenge request latency and server errors

In Vercel Logs, select **Production** and a bounded UTC window. Search application messages for `api.request`. Each event contains the route template, HTTP method, status, server duration in milliseconds, and the `x-request-id` returned to the caller. Invalid inbound correlation IDs receive a generated ID. Paths use route templates without dynamic values or query strings. Statuses `500`–`599` use the error level. The telemetry event excludes identities, bodies, cookies, authorization headers, and exception details. [Vercel Runtime Logs](https://vercel.com/docs/logs/runtime)

For a 5xx entry, search the same `requestId` for `api.unhandled` or `api.health.database`. These diagnostics record a recognized error class and, when available, a PostgreSQL SQLSTATE or known connection code. Raw messages, stack traces, queries and parameters stay out of these events.

For each of `/api/challenge/start`, `/api/challenge/active`, `/api/challenge/submit`, `/api/challenge/finish`, `/api/challenge/daily/status`, and `/api/challenge/daily/start`, report the UTC window, request count, p50 and p95 of `durationMs`, and `5xx count / total requests`. Treat `400`, `401`, and `409` as client outcomes and count them separately. For an empty window record `NO_DATA`.

Synthetic probes and smoke tests confirm that monitoring works and can diagnose individual requests with matching correlation IDs. Use production gameplay traffic and its sample size for a latency or error-rate baseline. Exclude known smoke windows or individual request IDs from that baseline.

---

## 3. Common Failure Scenarios & Mitigation

### Scenario A: Database Connection Pool Exhaustion
- **Symptoms**: High request latency, `/api/health` returns 503, API endpoints return 500.
- **Root Causes**:
  - Connection pooler port mismatch (using transaction pooler 6543 for long connections or DDL).
  - Unclosed connection leaks.
- **Actions**:
  1. Inspect active connections in Supabase Dashboard (`Reports -> Database`).
  2. Confirm `DATABASE_URL` uses session pooler on port `5432` or transaction pooler with `?pgbouncer=true` on `6543`.
  3. Restart server instances or kill idle connections via Supabase SQL Editor:
     ```sql
     SELECT pg_terminate_backend(pid)
     FROM pg_stat_activity
     WHERE state = 'idle' AND state_change < current_timestamp - INTERVAL '5 minutes';
     ```

### Scenario B: Leaked Credential Emergency Rotation
- **Symptoms**: Credential found in public repo, logs, or third-party leak.
- **Actions**:
  1. **Supabase Database Password**:
     - Go to `Supabase Dashboard -> Project Settings -> Database -> Database password`.
     - Click **Reset database password**.
     - Update environment variables in Vercel (`DATABASE_URL`, `DIRECT_URL`).
     - Trigger a new deployment.
  2. **Supabase Publishable / Service Keys**:
     - Rotate keys in `Project Settings -> API`.
     - Update `PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Web and `local.properties` in Android.

### Scenario C: Rate Limiting Storm / False Positives
- **Symptoms**: Legitimate users receiving HTTP `429 Too Many Requests`.
- **Root Causes**:
  - Multiple users sharing a single NAT/corporate IP.
  - Aggressive pollers or stale client loops.
- **Actions**:
  1. Check structured logs for `x-request-id` and client IPs triggering rate limits.
  2. Adjust rate limit thresholds if user volume has scaled legitimately. Game endpoints are in `GAME_RATE_LIMITS` (`src/lib/server/security/guest-rate-limit.ts`); other endpoints set theirs in the route.

**Game endpoint limits (requests per minute).** A signed-in user has one quota by user id. A guest has their own quota (by the hash of their guest token), and all guests behind one IP address also share a ceiling, which covers clients that drop or change the guest cookie.

| Endpoint | Per user or guest | Guest ceiling per IP |
| --- | --- | --- |
| `challenge/submit` | 60 | 600 |
| `challenge/start`, `challenge/finish`, `challenge/daily/start` | 20 | 120 |
| `challenge/daily/status`, `challenge/daily/calendar` | 60 | 300 |
| `duel/accept` | 30 | 120 |

### Scenario D: Failed Database Migration
- **Symptoms**: Application build fails or database tables are out of sync with Drizzle schema.
- **Actions**:
  1. Note: Production migrations are decoupled from application build (`npm run build` does not run migrations).
  2. Inspect migration error logs using:
     ```bash
     npm run db:migrate:prod
     ```
  3. If a migration partially failed, review `drizzle/meta/_journal.json` and fix migration SQL before re-running.
