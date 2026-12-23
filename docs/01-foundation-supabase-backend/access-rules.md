# Database access rules

The rules are created by `drizzle/0015_access_rules.sql`.

## Expected state

| Item | State |
| --- | --- |
| Row level security | Enabled on all 18 `public` tables and on `drizzle.__drizzle_migrations`, never forced. The application server connects as the table owner and is not restricted by it. |
| `anon` | No table privileges. |
| `authenticated` | `SELECT` on `users_profile`, `categories`, `question_rules`, `challenge_configs`; `UPDATE` of `users_profile.display_name` only. Policies limit the rows. |
| `service_role` | Unchanged. |
| Policies | 12, on `users_profile`, `categories`, `question_rules`, `challenge_configs`, `challenge_sessions`, `session_questions`, `session_answers`, `admin_audit_log`. |
| New tables | Default privileges give `anon` and `authenticated` nothing. |

On plain PostgreSQL (CI) only row level security is enabled: grants need the two client roles, and policies also need `auth.uid()`.

## Who reads the database

- **Web:** SvelteKit server code, as the table owner. The browser uses Supabase for authentication only.
- **Android:** calls `/auth/v1` and Edge Functions, and queries no table directly. The Edge Functions use the `service_role` key.

## Adding a table

Add `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` to the migration that creates it, and add the table to `access-rules-check.sql`. `access-rules.integration.spec.ts` fails for a `public` table without row level security. Grant client privileges only when a client has to query the table directly.

## Comparing a database (before and after applying)

Run [`access-rules-check.sql`](./access-rules-check.sql) in the Supabase SQL editor. It is a single `SELECT`. No rows means the database matches. Otherwise each row is `missing` or `extra`; keep the output, it is what a rollback needs.

Before applying to a database that already has rules, check that:

- every `extra` **privilege** or **default privilege** row is one you accept losing, because the migration revokes it;
- `missing` or `extra` **policy** rows are understood: a table that already has any policy is left untouched, so differently named or defined policies stay as they are.

## Applying

Merging does not apply the migration. Production migrations run only from the manually dispatched `Database Migrations` workflow (see [migration lifecycle](../productization/DATABASE-MIGRATION-LIFECYCLE.md)). Enabling row level security takes a short exclusive lock on each table, so apply at a quiet time.

## Rollback

The migration changes no data. To undo a change, run only the statements for what the comparison showed as different **before** applying:

```sql
-- A privilege that was listed as extra (example):
grant select on public.categories to anon;
-- Default privileges, if they were listed as extra:
alter default privileges in schema public grant all on tables to anon, authenticated;
-- Row level security, for a table that was listed as disabled:
alter table public.rate_limits disable row level security;
-- A policy that was listed as missing:
drop policy if exists "answers own read" on public.session_answers;
```

Drizzle keeps the record of the applied migration. To have it run again later, also remove that record:

```sql
delete from drizzle.__drizzle_migrations where created_at = 1798000460857;
```
