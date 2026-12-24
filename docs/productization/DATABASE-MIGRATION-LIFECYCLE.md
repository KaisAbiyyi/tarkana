# Database Migration Lifecycle & Operational Runbook

> **Target**: PostgreSQL / Supabase Migration Pipeline  
> **Schema Authority**: Drizzle ORM (`src/lib/server/db/schema.ts`)  
> **Hard Rule**: Never make production migration execution dependent on an opaque application-build side effect.

---

## 1. Migration Philosophy & Rules

1. **Decoupled from Application Build**:
   - `npm run build` MUST NEVER execute database migrations.
   - Build-time migration side effects lead to failed deployments, lock contention on connection poolers, and catastrophic rollback scenarios.
2. **Deterministic Schema Changes**:
   - Drizzle schema is the sole source of truth.
   - Every schema modification generates a versioned SQL migration file in `drizzle/` with snapshot tracking in `drizzle/meta/`.
3. **Cross-Platform Compatibility**:
   - Schema alterations must maintain backwards compatibility with the native Android client (`tarkana-android`).
   - Breaking field changes require phased rollout: expand -> migrate -> contract.
4. **Concurrency Safety via Advisory Locks**:
   - Migrations acquire a cluster-wide PostgreSQL advisory lock (`pg_advisory_lock`) to serialize executions and prevent race conditions between simultaneous deployment pipelines.

---

## 2. The Expand-Contract (Two-Phase) Migration Strategy

To achieve zero-downtime releases and maintain compatibility between running web clients, background workers, and mobile apps (`tarkana-android`), all breaking schema transformations must follow the **Expand-Contract Pattern**:

```text
Phase 1: EXPAND (Deploy Migration)
  ├── Add new nullable columns or tables with default values.
  ├── Existing code continues reading/writing old columns.
  └── Android client continues operating uninterrupted.

Phase 2: DUAL-WRITE & TRANSITION (Deploy Application)
  ├── Application code writes to both old and new columns.
  ├── Application reads from new columns with fallback to old.
  └── Background backfill script copies legacy rows to new format.

Phase 3: CONTRACT (Deploy Clean-up Migration)
  ├── Apply NOT NULL constraints, unique indexes, or foreign keys to new columns.
  ├── Remove dual-writing and legacy fallbacks in application code.
  └── Drop old deprecated columns or legacy tables.
```

### Critical Rules for Zero-Downtime Changes:
- **Adding Columns**: Always add as `NULL` or with a database `DEFAULT`. Never add a `NOT NULL` column without a default to an existing table with rows.
- **Renaming Columns**: Never rename a column directly with `ALTER TABLE RENAME COLUMN`. Instead, add the new column (Expand), dual-write, backfill, and drop the old column (Contract).
- **Dropping Columns**: Deprecate in application code first; deploy code that no longer references the column; verify logs/metrics; then drop in a follow-up migration.

---

## 3. Local & Development Workflow

### Step 1: Modify Schema
Edit table definitions in `src/lib/server/db/schema.ts`.

### Step 2: Generate Migration SQL
Run:
```bash
npm run db:generate
```
This generates a new timestamped `.sql` file in `drizzle/` and records the migration snapshot in `drizzle/meta/_journal.json`.

### Step 3: Apply Migrations Locally
Apply against your local PostgreSQL instance:
```bash
npm run db:migrate
```

---

## 4. Production Migration Lifecycle & Concurrency Protection

### Step 1: Pre-Migration Validation
Inspect the generated SQL for non-destructive operations according to the Expand-Contract rules above.

### Step 2: Connection & Pooler Handling
Supabase provides two distinct connection mechanisms:
- **Transaction Pooler (Port 6543)**: Intended for fast serverless queries. **DDL statements (ALTER TABLE, CREATE TABLE) fail on port 6543** due to transaction-level pooling.
- **Session Pooler / Direct Connection (Port 5432)**: Required for executing DDL migrations.

Our production migration script (`scripts/migrate-production.mjs`) automatically detects and handles this:
- If a pooler connection URL on port `6543` is supplied, it automatically swaps the port to `5432` for migration execution.
- It validates the username structure (`postgres.<project-ref>`) required by Supabase poolers.

### Step 3: Cluster-Wide Concurrency Lock (`pg_advisory_lock`)
To ensure that multiple parallel CI workers or deployment triggers cannot execute migrations simultaneously:
1. `scripts/migrate-production.mjs` executes:
   ```sql
   SELECT pg_advisory_lock(hashtext('tarkana_production_migrations'));
   ```
2. Migrations run inside the acquired lock.
3. The advisory lock is unconditionally released in a `finally` block:
   ```sql
   SELECT pg_advisory_unlock(hashtext('tarkana_production_migrations'));
   ```

### Step 4: Execution via GitHub Actions (Controlled Dispatch)
Production migrations are triggered explicitly via GitHub Actions:
- Workflow: `.github/workflows/migration.yml`
- Trigger: `workflow_dispatch` only, never on push.
- Environment: `production` (GitHub environment names are not case sensitive, so this is the `Production` environment). There is no staging environment. Do not add one to the workflow options before it exists in the repository settings, because GitHub creates an unknown environment on first use, without protection rules or secrets.
- Runs for the same environment are serialized; a run in progress is never cancelled.
- The workflow sets `RUN_PRODUCTION_MIGRATIONS=true`. It is not a secret.

Command executed by CI:
```bash
node scripts/migrate-production.mjs
```

The script exits with code 1 when:
- no connection string is set (`DIRECT_URL`, `POSTGRES_URL_NON_POOLING`, `DATABASE_URL` or `POSTGRES_URL`), including `npm run db:migrate:prod` by hand. The only skip with exit code 0 is a Vercel build that did not set `RUN_PRODUCTION_MIGRATIONS=true`;
- the connection string cannot be parsed, or the database cannot be reached;
- a migration fails;
- after migrating, an entry of `drizzle/meta/_journal.json` is recorded neither by its timestamp nor by its file hash. Drizzle only applies entries newer than the latest recorded one, so an older gap would otherwise pass silently.

### Step 5: Owner setup (once)
1. In **Settings > Environments > Production > Environment secrets**, add:
   - `DIRECT_URL`: a connection string that supports DDL, on port 5432. GitHub-hosted runners have no IPv6, and the Supabase direct host is IPv6 only without the IPv4 add-on, so use the **Session pooler** string unless that add-on is enabled. Percent-encode special characters in the password.
   - `PUBLIC_SUPABASE_URL`: only needed if the pooler username is plain `postgres` instead of `postgres.<project-ref>`.

   `DATABASE_URL` is accepted as an alternative to `DIRECT_URL`; one of the two is enough. Store them as environment secrets, not repository secrets, so that only jobs that pass the environment's protection rules can read them.
2. In the same environment, enable **Required reviewers** and add yourself. Leave **Prevent self-review** off if you are the only reviewer, or you cannot approve your own runs. Under **Deployment branches and tags**, limit the environment to `main` if nothing else that deploys to `Production` needs another branch.
3. Run **Actions > Database Migrations > Run workflow** from `main` and approve it. Do this first run when production is expected to be up to date.

### Step 6: Reading the output
A run with nothing to apply ends like this (the counts match the number of entries in the journal, 16 at the time of writing):

```text
Migrations recorded before: 16 (latest: 0015_access_rules, created_at 1798000460857 = 2026-12-23T04:34:20.857Z)
Migrations recorded after: 16 (latest: 0015_access_rules, created_at 1798000460857 = 2026-12-23T04:34:20.857Z)
Migrations completed successfully: applied 0, nothing to apply.
All 16 migrations in the repository journal are recorded.
```

A run that applies migrations reports a higher count after than before and `applied N.` If it reports `Not recorded: <tags>`, compare the history with the journal before changing anything (read-only):

```sql
select id, hash, created_at from drizzle.__drizzle_migrations order by created_at;
```

---

### Access rules
Every migration that creates a `public` table must enable row level security on it. See [database access rules](../01-foundation-supabase-backend/access-rules.md) for the expected state, the read-only comparison query and rollback.

---

## 5. Rollback & Recovery Procedures

If a migration encounters an error during execution:
1. The script stops, releases the advisory lock and exits with code 1.
2. Review the error details logged by `scripts/migrate-production.mjs`.
3. Revert unapplied entries in `drizzle/meta/_journal.json` if necessary.
4. If a partial DDL occurred prior to a failure, apply the compensatory rollback script manually via Supabase SQL Editor before re-triggering the workflow.

---

## 6. WP02 production recovery record (2026-11-28)

- **Project**: Supabase project `nlhqorniufcdbyzuoqgq` restored to `ACTIVE_HEALTHY`.
- **Recovery method**: Schema recovery plus RLS hardening was applied manually by the owner via the Supabase SQL Editor, as one atomic script.
- **Reproducibility limitation**: The exact script was not archived in the repository. This recovery is therefore not byte-reproducible from the repo.
- **Post-recovery state**:
  - `drizzle.__drizzle_migrations` showed 15 of 15 rows matching migrations `0000` through `0014`.
  - All 18 tables in `public` and `drizzle.__drizzle_migrations` (1 of 1 in `drizzle`) had `rowsecurity = true`. Across both schemas, RLS was enabled on 19 of 19 tables.
- **Re-check queries**:

  ```sql
  -- Expect 15 (migrations 0000 through 0014)
  select count(*) from drizzle.__drizzle_migrations;

  -- Expect rls_enabled = total: 18 for public and 1 for drizzle
  select schemaname,
         count(*) filter (where rowsecurity) as rls_enabled,
         count(*) as total
  from pg_tables
  where schemaname in ('public', 'drizzle')
  group by schemaname
  order by schemaname;
  ```

- **Evidence**: GitHub Issue #65, receipt comment.
- **Follow-up**: Future production schema changes must go through `scripts/migrate-production.mjs` or a reviewed migration. Ad-hoc SQL Editor runs against production are not an acceptable path for schema changes.
