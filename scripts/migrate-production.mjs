import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import pg from 'pg';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
dotenv.config({ quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsFolder = path.resolve(__dirname, '../drizzle');

const URL_VARIABLES = ['DIRECT_URL', 'POSTGRES_URL_NON_POOLING', 'DATABASE_URL', 'POSTGRES_URL'];

/** The repository's migrations, in journal order. */
function readRepositoryMigrations() {
	const { entries } = JSON.parse(
		readFileSync(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')
	);
	return readMigrationFiles({ migrationsFolder }).map((file, i) => ({
		tag: entries[i].tag,
		when: file.folderMillis,
		hash: file.hash
	}));
}

/** The migrations recorded in the database. Empty when the history table does not exist yet. */
async function readHistory(client) {
	const table = await client.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS name");
	if (!table.rows[0].name) return [];
	const { rows } = await client.query(
		'SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at'
	);
	return rows.map((row) => ({ hash: row.hash, when: Number(row.created_at) }));
}

function describeHistory(history, repository) {
	const latest = history.at(-1);
	if (!latest) return '0';
	const tag =
		repository.find((m) => m.when === latest.when)?.tag ?? 'not in the repository journal';
	return `${history.length} (latest: ${tag}, created_at ${latest.when} = ${new Date(latest.when).toISOString()})`;
}

/**
 * Error text that is safe for a public log: the connection string, username and password are
 * removed. The error object is never printed whole, because it can carry connection settings.
 */
function describeError(err, databaseUrl) {
	const { username, password } = new URL(databaseUrl);
	const secrets = [databaseUrl, password, username, username.split('.')[0]]
		.flatMap((value) => {
			try {
				return [value, decodeURIComponent(value)];
			} catch {
				return [value];
			}
		})
		.filter(Boolean)
		.sort((a, b) => b.length - a.length);

	// A refused connection to a host with several addresses has an empty message of its own.
	const messages = [err, ...(err.errors ?? []), err.cause].map((e) => e?.message).filter(Boolean);
	const code = err.code ?? err.cause?.code;
	if (code) messages.push(`(code ${code})`);

	return secrets.reduce((text, secret) => text.replaceAll(secret, '***'), messages.join('\n'));
}

async function run() {
	console.log('Initializing production migration runner...');

	if (process.env.VERCEL && process.env.RUN_PRODUCTION_MIGRATIONS !== 'true') {
		console.warn(
			'Skipping production migrations during Vercel build. Set RUN_PRODUCTION_MIGRATIONS=true to run them explicitly.'
		);
		process.exit(0);
	}

	let databaseUrl = URL_VARIABLES.map((name) => process.env[name]?.trim()).find(Boolean);

	// Past the Vercel guard the run was asked for, so doing nothing must not look like success.
	if (!databaseUrl) {
		console.error(
			`No database connection string is set, so no migration was run. Set one of: ${URL_VARIABLES.join(', ')}.`
		);
		process.exit(1);
	}

	const getSupabaseProjectRef = () => {
		const candidates = [
			process.env.PUBLIC_SUPABASE_URL,
			process.env.SUPABASE_URL,
			process.env.VITE_SUPABASE_URL,
			process.env.NEXT_PUBLIC_SUPABASE_URL
		];

		for (const candidate of candidates) {
			if (!candidate) continue;

			try {
				const hostname = new URL(candidate).hostname;
				const match = hostname.match(/^([^.]+)\.supabase\.co$/);
				if (match) return match[1];
			} catch {
				const match = candidate.match(/https?:\/\/([^.]+)\.supabase\.co/);
				if (match) return match[1];
			}
		}

		return undefined;
	};

	// Fix missing project ref in username for Supabase pooler URLs.
	try {
		const parsed = new URL(databaseUrl);
		if (parsed.username === 'postgres' && parsed.hostname.endsWith('.pooler.supabase.com')) {
			const projectRef = getSupabaseProjectRef();
			if (projectRef) {
				parsed.username = `postgres.${projectRef}`;
				databaseUrl = parsed.toString();
				console.log('Appended project ref to database username.');
			}
		}
	} catch {
		// Ignore invalid URL parse errors here
	}

	// Supabase transaction pooler (6543) does not support DDL statements (migrations).
	// If we detect port 6543, we automatically switch to the session pooler on port 5432.
	if (!process.env.DIRECT_URL && databaseUrl.includes('.pooler.supabase.com:6543')) {
		console.log(
			'Detected Supabase Transaction Pooler (port 6543). Switching to Session Pooler (port 5432) for migrations...'
		);
		databaseUrl = databaseUrl.replace(':6543', ':5432');
	}

	let parsedUrl;
	try {
		parsedUrl = new URL(databaseUrl);
	} catch {
		// The parse error carries the whole input, so it is not printed.
		console.error(
			'The database connection string is not a valid URL. Check its format and percent-encode special characters in the password.'
		);
		process.exit(1);
	}

	if (parsedUrl.hostname.endsWith('.pooler.supabase.com') && parsedUrl.username === 'postgres') {
		console.error(
			'Supabase pooler URLs require username "postgres.<project-ref>". Set PUBLIC_SUPABASE_URL or DIRECT_URL so migrations can authenticate.'
		);
		process.exit(1);
	}

	console.log(
		`Target cluster: ${parsedUrl.hostname}:${parsedUrl.port || '5432'} (Database: ${parsedUrl.pathname.slice(1) || 'postgres'})`
	);

	// Create a postgres pool
	const pool = new pg.Pool({
		connectionString: databaseUrl,
		connectionTimeoutMillis: 30_000,
		ssl:
			databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1')
				? false
				: { rejectUnauthorized: false }
	});

	let client;
	try {
		client = await pool.connect();
	} catch (connErr) {
		console.error('Failed to establish database connection:', describeError(connErr, databaseUrl));
		await pool.end();
		process.exit(1);
	}

	try {
		console.log('Acquiring PostgreSQL migration concurrency lock (pg_advisory_lock)...');
		await client.query("SELECT pg_advisory_lock(hashtext('tarkana_production_migrations'))");
		console.log('Concurrency lock acquired. Executing Drizzle migrations...');

		const repository = readRepositoryMigrations();
		const before = await readHistory(client);
		console.log(`Migrations recorded before: ${describeHistory(before, repository)}`);

		const db = drizzle(client);
		await migrate(db, { migrationsFolder });

		const after = await readHistory(client);
		console.log(`Migrations recorded after: ${describeHistory(after, repository)}`);

		// Drizzle only applies entries newer than the latest recorded one, so an older gap is
		// skipped without an error. Either the journal timestamp or the file hash counts.
		const times = new Set(after.map((m) => m.when));
		const hashes = new Set(after.map((m) => m.hash));
		const missing = repository.filter((m) => !times.has(m.when) && !hashes.has(m.hash));
		if (missing.length > 0) {
			console.error(
				`Migration history does not cover the repository journal. Not recorded: ${missing.map((m) => m.tag).join(', ')}.`
			);
			process.exitCode = 1;
			return;
		}

		const applied = after.length - before.length;
		console.log(
			applied === 0
				? 'Migrations completed successfully: applied 0, nothing to apply.'
				: `Migrations completed successfully: applied ${applied}.`
		);
		console.log(`All ${repository.length} migrations in the repository journal are recorded.`);
	} catch (err) {
		console.error('Migration failed!', describeError(err, databaseUrl));
		process.exitCode = 1;
	} finally {
		try {
			await client.query("SELECT pg_advisory_unlock(hashtext('tarkana_production_migrations'))");
			console.log('Concurrency lock released.');
		} catch (unlockErr) {
			console.warn(
				'Warning: Could not release advisory lock:',
				describeError(unlockErr, databaseUrl)
			);
		}
		client.release();
		await pool.end();
	}
}
run();
