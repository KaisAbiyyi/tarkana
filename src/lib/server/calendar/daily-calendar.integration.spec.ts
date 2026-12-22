import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { inArray } from 'drizzle-orm';
import * as schema from '$lib/server/db/schema';
import {
	challengeSessions,
	dailyChallengeAttempts,
	dailyChallenges,
	usersProfile
} from '$lib/server/db/schema';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDailyCalendarService } from './daily-calendar-service';

const DAY_MS = 86_400_000;

// A random far-future block of consecutive days, so parallel runs rarely overlap.
function makeFutureDateBlock(length: number): string[] {
	const start = Date.UTC(randomInt(2200, 9999), 0, 1 + randomInt(0, 360));
	return Array.from({ length }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0, 10));
}

function isUniqueViolation(err: unknown): boolean {
	let cur: unknown = err;
	while (cur && typeof cur === 'object') {
		const candidate = cur as { code?: unknown; cause?: unknown };
		if (candidate.code === '23505') return true;
		cur = candidate.cause;
	}
	return false;
}

describe('Real Database Daily Calendar Source', () => {
	const dbUrl =
		process.env.TEST_DATABASE_URL ||
		(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : null);

	let pool: pg.Pool | null = null;
	let db: ReturnType<typeof drizzle<typeof schema>> | null = null;

	// Unique per run: cleanup must only ever touch rows this run created.
	const runId = randomUUID();
	const userId = randomUUID();
	const otherUserId = randomUUID();
	const guestTokenHash = randomBytes(32).toString('hex');
	const dailyIds = Array.from({ length: 5 }, () => randomUUID());
	const sessionIds = Array.from({ length: 9 }, () => randomUUID());
	let dates: string[] = [];

	// The whole block is one INSERT, so a date collision leaves no partial rows behind.
	async function insertDailyBlock() {
		for (let attempt = 0; attempt < 10; attempt++) {
			const block = makeFutureDateBlock(dailyIds.length);
			try {
				await db!.insert(dailyChallenges).values(
					block.map((challengeDate, i) => ({
						id: dailyIds[i],
						challengeDate,
						seed: `calendar_${runId}_${i}`,
						totalQuestions: 10,
						puzzleSnapshot: []
					}))
				);
				dates = block;
				return;
			} catch (err) {
				if (!isUniqueViolation(err) || attempt === 9) throw err;
			}
		}
	}

	async function cleanup() {
		if (!db) return;
		await db
			.delete(dailyChallengeAttempts)
			.where(inArray(dailyChallengeAttempts.dailyChallengeId, dailyIds));
		await db.delete(challengeSessions).where(inArray(challengeSessions.id, sessionIds));
		await db.delete(dailyChallenges).where(inArray(dailyChallenges.id, dailyIds));
		await db.delete(usersProfile).where(inArray(usersProfile.id, [userId, otherUserId]));
	}

	async function insertAttempt(input: {
		n: number;
		dayIndex: number;
		userId: string | null;
		guestTokenHash?: string | null;
		status?: 'completed' | 'abandoned' | 'in_progress';
		isOfficial?: boolean;
		isSuspicious?: boolean;
	}) {
		const status = input.status ?? 'completed';
		await db!.insert(challengeSessions).values({
			id: sessionIds[input.n],
			userId: input.userId,
			challengeType: 'daily',
			status,
			totalQuestions: 10,
			ratingBefore: 0,
			ratingAfter: 0,
			rankBefore: 'Unranked',
			rankAfter: 'Unranked',
			isSuspicious: input.isSuspicious ?? false
		});
		await db!.insert(dailyChallengeAttempts).values({
			dailyChallengeId: dailyIds[input.dayIndex],
			sessionId: sessionIds[input.n],
			userId: input.userId,
			guestTokenHash: input.guestTokenHash ?? null,
			distinctId: `calendar-dist-${runId}-${input.n}`,
			isOfficial: input.isOfficial ?? true,
			status,
			score: 10,
			accuracy: 10 * (input.n + 1),
			totalTimeSeconds: 60,
			completedAt: status === 'completed' ? new Date() : null
		});
	}

	beforeAll(async () => {
		if (!dbUrl) {
			console.log(
				'Skipping real-DB calendar test: No TEST_DATABASE_URL or localhost DATABASE_URL.'
			);
			return;
		}
		// Only a connection failure may skip; later setup errors must fail the suite.
		try {
			pool = new pg.Pool({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
			const client = await pool.connect();
			await client.query('SELECT 1');
			client.release();
		} catch (err: unknown) {
			console.warn(
				'Could not connect to test database. Calendar test will skip.',
				(err as Error).message
			);
			if (pool) await pool.end();
			pool = null;
			return;
		}
		db = drizzle(pool, { schema });

		await db.insert(usersProfile).values([
			{ id: userId, displayName: 'CalendarTester', rating: 0, rank: 'Unranked' },
			{ id: otherUserId, displayName: 'OtherCalendarTester', rating: 0, rank: 'Unranked' }
		]);
		await insertDailyBlock();

		// User: days 0, 1 completed; day 2 suspicious; day 3 abandoned; day 4 completed
		// plus an unofficial duplicate on day 4.
		await insertAttempt({ n: 0, dayIndex: 0, userId });
		await insertAttempt({ n: 1, dayIndex: 1, userId });
		await insertAttempt({ n: 2, dayIndex: 2, userId, isSuspicious: true });
		await insertAttempt({ n: 3, dayIndex: 3, userId, status: 'abandoned' });
		await insertAttempt({ n: 4, dayIndex: 4, userId });
		await insertAttempt({ n: 5, dayIndex: 4, userId, isOfficial: false });
		// Another user's completion must never leak into this user's streak.
		await insertAttempt({ n: 6, dayIndex: 2, userId: otherUserId });
		// Guest: days 3 and 4 completed under a guest token.
		await insertAttempt({ n: 7, dayIndex: 3, userId: null, guestTokenHash });
		await insertAttempt({ n: 8, dayIndex: 4, userId: null, guestTokenHash });
	});

	afterAll(async () => {
		try {
			await cleanup();
		} finally {
			if (pool) await pool.end();
		}
	});

	it("returns the same days as the streak source, with that day's official accuracy", async () => {
		if (!db) {
			console.log('Test skipped (no live DB connection)');
			expect(true).toBe(true);
			return;
		}

		const repo = createDailyRepository(db);
		for (const identity of [{ userId }, { guestTokenHash }]) {
			const results = await repo.listCompletedDailyResults(identity);
			expect(results.map((r) => r.challengeDate)).toEqual(
				await repo.listCompletedDailyDates(identity)
			);
		}
		// Suspicious, abandoned, unofficial and other users' attempts are all absent.
		expect(await repo.listCompletedDailyResults({ userId })).toEqual([
			{ challengeDate: dates[0], accuracy: 10 },
			{ challengeDate: dates[1], accuracy: 20 },
			{ challengeDate: dates[4], accuracy: 50 }
		]);
	});

	it('serves a month sliced from that history, scoped to the identity', async () => {
		if (!db) {
			console.log('Test skipped (no live DB connection)');
			expect(true).toBe(true);
			return;
		}

		const service = createDailyCalendarService(createDailyRepository(db));
		const month = dates[4].slice(0, 7);
		const view = await service.getMonth({ guestTokenHash }, dates[4], month);

		expect(view.days).toEqual(
			[
				{ date: dates[3], status: 'completed', accuracy: 80 },
				{ date: dates[4], status: 'completed', accuracy: 90 }
			].filter((day) => day.date.startsWith(month))
		);
		expect(view.firstMonth).toBe(dates[3].slice(0, 7));
	});
});
