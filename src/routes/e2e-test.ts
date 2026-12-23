import { test as base } from '@playwright/test';
import pg from 'pg';

export { expect } from '@playwright/test';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Every E2E guest is 127.0.0.1, so they all draw from one per-IP rate limit. Empties the counters
 * of the local test database so one test's requests cannot use up the next one's quota.
 */
async function clearRateLimits(): Promise<void> {
	const url = process.env.DATABASE_URL;
	// Without a database the app counts in the dev server's memory, which tests cannot reach.
	if (!url) return;
	const { hostname } = new URL(url);
	if (!LOCAL_HOSTS.includes(hostname)) {
		throw new Error(`E2E tests only reset rate limits on a localhost database, not ${hostname}`);
	}

	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		await client.query('DELETE FROM rate_limits');
	} finally {
		await client.end();
	}
}

/** `test` for specs that play as a guest against the real API. */
export const test = base.extend<{ freshRateLimits: void }>({
	freshRateLimits: [
		// eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring form.
		async ({}, use) => {
			await clearRateLimits();
			await use();
		},
		{ auto: true }
	]
});
