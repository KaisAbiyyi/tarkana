import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const script = path.resolve('scripts/migrate-production.mjs');
const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as {
	entries: { tag: string; when: number }[];
};
const total = entries.length;

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : null);

/** An empty working directory, so the script cannot pick up a `.env` file. */
let cwd: string;

beforeAll(() => {
	cwd = mkdtempSync(path.join(tmpdir(), 'migrate-'));
});

afterAll(() => {
	rmSync(cwd, { recursive: true, force: true });
});

/** Runs the script with only the given connection settings. */
function runScript(env: Record<string, string> = {}) {
	return new Promise<{ code: number; output: string }>((resolve) => {
		execFile(
			process.execPath,
			[script],
			{
				cwd,
				env: {
					...process.env,
					VERCEL: '',
					RUN_PRODUCTION_MIGRATIONS: 'true',
					DIRECT_URL: '',
					POSTGRES_URL_NON_POOLING: '',
					DATABASE_URL: '',
					POSTGRES_URL: '',
					...env
				},
				timeout: 50_000
			},
			(error, stdout, stderr) => {
				const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
				resolve({ code, output: stdout + stderr });
			}
		);
	});
}

describe('Production migration script', { timeout: 60_000 }, () => {
	it('fails when migrations were requested without a connection string', async () => {
		for (const url of ['', '   ']) {
			const { code, output } = await runScript({ DIRECT_URL: url });

			expect(code).toBe(1);
			expect(output).toContain('no migration was run');
			expect(output).toContain('DIRECT_URL');
			expect(output).toContain('DATABASE_URL');
		}
	});

	it('fails when run by hand without a connection string', async () => {
		const { code } = await runScript({ RUN_PRODUCTION_MIGRATIONS: '' });

		expect(code).toBe(1);
	});

	it('skips a Vercel build that did not request migrations', async () => {
		const { code, output } = await runScript({ VERCEL: '1', RUN_PRODUCTION_MIGRATIONS: '' });

		expect(code).toBe(0);
		expect(output).toContain('Skipping production migrations');
	});

	it('does not print a connection string it cannot parse', async () => {
		const { code, output } = await runScript({
			DIRECT_URL: 'postgresql://someone:fake-pass#word@localhost:5432/app'
		});

		expect(code).toBe(1);
		expect(output).toContain('not a valid URL');
		expect(output).not.toContain('fake-pass');
	});

	it('fails without printing credentials when the database is unreachable', async () => {
		// Port 1 is reserved and has no PostgreSQL server.
		const { code, output } = await runScript({
			DIRECT_URL: 'postgresql://fake-user:fake-password@127.0.0.1:1/app'
		});

		expect(code).toBe(1);
		expect(output).toContain('Failed to establish database connection');
		expect(output).toContain('ECONNREFUSED');
		expect(output).not.toContain('fake-user');
		expect(output).not.toContain('fake-password');
	});
});

describe.skipIf(!dbUrl)('Production migration script on a database', { timeout: 60_000 }, () => {
	const database = `migrate_${randomBytes(6).toString('hex')}`;
	let url: string;

	async function query(connectionString: string, statement: string) {
		const client = new pg.Client({ connectionString });
		await client.connect();
		try {
			return await client.query(statement);
		} finally {
			await client.end();
		}
	}

	beforeAll(async () => {
		await query(dbUrl!, `CREATE DATABASE ${database}`);
		const target = new URL(dbUrl!);
		target.pathname = `/${database}`;
		url = target.toString();
	});

	afterAll(async () => {
		await query(dbUrl!, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
	});

	it('applies every migration to a fresh database and reports the count', async () => {
		const { code, output } = await runScript({ DIRECT_URL: url });

		expect(code, output).toBe(0);
		expect(output).toContain('Migrations recorded before: 0');
		expect(output).toContain(
			`Migrations recorded after: ${total} (latest: ${entries.at(-1)!.tag}, created_at ${entries.at(-1)!.when}`
		);
		expect(output).toContain(`applied ${total}.`);
	});

	it('reports nothing to apply on the next run', async () => {
		const { code, output } = await runScript({ DIRECT_URL: url });

		expect(code, output).toBe(0);
		expect(output).toContain(`Migrations recorded before: ${total}`);
		expect(output).toContain('applied 0, nothing to apply');
	});

	it('fails when an older migration is missing from the recorded history', async () => {
		await query(
			url,
			`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${entries[1].when}`
		);

		const { code, output } = await runScript({ DIRECT_URL: url });

		expect(code, output).toBe(1);
		expect(output).toContain(`Not recorded: ${entries[1].tag}.`);
	});

	it('removes the username and password from a server error', async () => {
		const target = new URL(url);
		target.username = 'fake_migrator';
		target.password = 'fake-password';

		const { code, output } = await runScript({ DIRECT_URL: target.toString() });

		expect(code).toBe(1);
		expect(output).toContain('***');
		expect(output).not.toContain('fake_migrator');
		expect(output).not.toContain('fake-password');
	});
});
