import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const migration = readFileSync('drizzle/0015_access_rules.sql', 'utf8').split(
	'--> statement-breakpoint'
);
const comparison = readFileSync(
	'docs/01-foundation-supabase-backend/access-rules-check.sql',
	'utf8'
);

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : null);

/**
 * Runs against its own database, built from the migrations alone, so a new table without row
 * level security fails here. Supabase is imitated inside a transaction that is rolled back,
 * which also undoes any role this creates.
 */
describe.skipIf(!dbUrl)('Database access rules', () => {
	const database = `access_rules_${randomBytes(6).toString('hex')}`;
	let pool: pg.Pool;

	beforeAll(async () => {
		const admin = new pg.Client({ connectionString: dbUrl! });
		await admin.connect();
		await admin.query(`CREATE DATABASE ${database}`);
		await admin.end();

		const url = new URL(dbUrl!);
		url.pathname = `/${database}`;
		pool = new pg.Pool({ connectionString: url.toString() });
		await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
	}, 60_000);

	afterAll(async () => {
		await pool?.end();
		const admin = new pg.Client({ connectionString: dbUrl! });
		await admin.connect();
		await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
		await admin.end();
	});

	it('enables row level security, without forcing it, on every public table', async () => {
		const { rows } = await pool.query<{ relname: string }>(`
			SELECT relname FROM pg_class
			WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
				AND (NOT relrowsecurity OR relforcerowsecurity)
		`);

		expect(rows).toEqual([]);
	});

	it('gives Supabase client roles only the intended access, when run repeatedly', async () => {
		const client = await pool.connect();
		/** The error code of a statement the current role runs, or null when it is allowed. */
		const errorCode = async (statement: string) => {
			await client.query('SAVEPOINT attempt');
			try {
				await client.query(statement);
				return null;
			} catch (error) {
				await client.query('ROLLBACK TO SAVEPOINT attempt');
				return (error as { code: string }).code;
			}
		};

		try {
			await client.query('BEGIN');
			await client.query(`
				DO $$
				DECLARE name text;
				BEGIN
					FOREACH name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
						IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = name) THEN
							EXECUTE format('CREATE ROLE %I NOLOGIN', name);
						END IF;
					END LOOP;
				END $$;
				CREATE SCHEMA auth;
				CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
					AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
				GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
				GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
				ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
			`);

			for (let run = 0; run < 2; run++) {
				for (const statement of migration) await client.query(statement);
			}

			expect((await client.query(comparison)).rows).toEqual([]);

			await client.query(`
				INSERT INTO users_profile (id, display_name)
				VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'Player A'),
					('bbbbbbbb-0000-4000-8000-000000000002', 'Player B');
				SET LOCAL ROLE authenticated;
				SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
			`);

			const own = await client.query('SELECT display_name FROM users_profile');
			expect(own.rows).toEqual([{ display_name: 'Player A' }]);
			expect(await errorCode(`UPDATE users_profile SET display_name = 'Renamed'`)).toBeNull();
			expect(await errorCode('SELECT * FROM categories')).toBeNull();

			const denied = '42501';
			expect(await errorCode('SELECT * FROM session_questions')).toBe(denied);
			for (const column of ['role', 'rating', 'rank']) {
				expect(await errorCode(`UPDATE users_profile SET ${column} = ${column}`)).toBe(denied);
			}

			await client.query('SET LOCAL ROLE anon');
			expect(await errorCode('SELECT * FROM users_profile')).toBe(denied);
		} finally {
			await client.query('ROLLBACK');
			client.release();
		}
	});
});
