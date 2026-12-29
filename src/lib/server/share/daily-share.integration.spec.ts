/**
 * Daily share text against the real database: who may read it, which rounds have one, and that
 * the payload carries nothing from the questions.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { User } from '@supabase/supabase-js';
import * as schema from '$lib/server/db/schema';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import { createShareRepository } from '$lib/server/db/repositories/share-repository';
import { GUEST_TOKEN_COOKIE, hashGuestToken } from '$lib/server/sessions/guest-token';
import { createFakeEvent } from '$lib/server/test/fakes';
import { createShareService } from './share-service';

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : null);

describe.skipIf(!dbUrl)('daily share against PostgreSQL', () => {
	let pool: pg.Pool;
	let db: ReturnType<typeof drizzle<typeof schema>>;
	let categoryId: string;
	let dailyId: string;
	// Far from real dates, so the leaderboard holds only this run's players.
	const date = `${randomInt(2200, 9999)}-06-${String(randomInt(1, 29)).padStart(2, '0')}`;
	const secret = `secret-${randomUUID()}`;

	beforeAll(async () => {
		pool = new pg.Pool({ connectionString: dbUrl!, max: 8 });
		db = drizzle(pool, { schema });
		categoryId = (await db.select().from(schema.categories).limit(1))[0].id;
		const [daily] = await db
			.insert(schema.dailyChallenges)
			.values({ challengeDate: date, seed: secret, totalQuestions: 3, puzzleSnapshot: [] })
			.returning();
		dailyId = daily.id;
	});

	afterAll(async () => {
		await pool?.end();
	});

	function service(today = date) {
		return createShareService(
			createShareRepository(db),
			createSessionRepository(db),
			createProfileRepository(db),
			createDailyRepository(db),
			() => new Date(`${today}T12:00:00.000Z`)
		);
	}

	const event = (userId: string | null, guestToken?: string) =>
		createFakeEvent(
			userId ? ({ id: userId } as User) : null,
			guestToken ? { [GUEST_TOKEN_COOKIE]: guestToken } : {}
		);

	async function play(options: {
		userId?: string;
		guestToken?: string;
		score?: number;
		isOfficial?: boolean;
		challengeType?: 'daily' | 'standard';
	}) {
		const { userId = null, guestToken, score = 500, isOfficial = true } = options;
		const challengeType = options.challengeType ?? 'daily';
		const [session] = await db
			.insert(schema.challengeSessions)
			.values({
				userId,
				guestToken: guestToken ? hashGuestToken(guestToken) : null,
				challengeType,
				status: 'completed',
				totalQuestions: 3,
				totalScore: score,
				completedAt: new Date()
			})
			.returning();
		const questions = await db
			.insert(schema.sessionQuestions)
			.values(
				[0, 1, 2].map((orderIndex) => ({
					sessionId: session.id,
					categoryId,
					questionType: 'number_sequence' as const,
					prompt: `${secret} prompt`,
					choices: [`${secret} option`, `${secret} answer`],
					correctAnswer: `${secret} answer`,
					explanation: `${secret} explanation`,
					difficultyScore: 100,
					timeLimitSeconds: 20,
					generatedSeed: secret,
					orderIndex
				}))
			)
			.returning();
		// Quick and right, slow and right, then nothing.
		await db.insert(schema.sessionAnswers).values(
			[3, 17].map((timeSpentSeconds, index) => ({
				sessionQuestionId: questions.find((q) => q.orderIndex === index)!.id,
				userId,
				selectedAnswer: `${secret} answer`,
				isCorrect: true,
				timeSpentSeconds
			}))
		);
		if (challengeType === 'daily') {
			await db.insert(schema.dailyChallengeAttempts).values({
				dailyChallengeId: dailyId,
				sessionId: session.id,
				userId,
				guestTokenHash: guestToken ? hashGuestToken(guestToken) : null,
				distinctId: randomUUID(),
				isOfficial,
				status: 'completed',
				score,
				completedAt: new Date()
			});
		}
		return { session, questions };
	}

	async function createPlayer(): Promise<string> {
		const id = randomUUID();
		await db.insert(schema.usersProfile).values({ id, displayName: 'Share Tester' });
		return id;
	}

	it('gives the owner a spoiler-free grid, and nobody else anything', async () => {
		const owner = await createPlayer();
		const rival = await createPlayer();
		const { session, questions } = await play({ userId: owner, score: 700 });

		const alone = await service().getDailyShare(event(owner), { sessionId: session.id });
		expect(alone?.percentile).toBeNull();

		await play({ userId: rival, score: 900 });
		const share = await service().getDailyShare(event(owner), { sessionId: session.id });

		expect(share).toMatchObject({ tiles: ['fast', 'slow', 'miss'], streak: 1, percentile: 100 });
		expect(share!.text).toContain('· 2/3 · Streak 1\nTop 100% so far today\n');
		expect(share!.text).toMatch(/\/share\/shr_[\w-]+$/);

		const payload = JSON.stringify(share);
		expect(Object.keys(share!).sort()).toEqual(
			['number', 'percentile', 'streak', 'text', 'tiles'].sort()
		);
		for (const hidden of [secret, session.id, categoryId, ...questions.map((q) => q.id)]) {
			expect(payload).not.toContain(hidden);
		}

		// Tomorrow the board is no longer "today".
		const nextDay = new Date(`${date}T00:00:00.000Z`);
		nextDay.setUTCDate(nextDay.getUTCDate() + 1);
		const later = await service(nextDay.toISOString().slice(0, 10)).getDailyShare(event(owner), {
			sessionId: session.id
		});
		expect(later?.percentile).toBeNull();

		// The public card DTO carries the grid and daily number, never streak or percentile.
		const publicId = share!.text.split('/share/')[1];
		const card = await service().getPublicShare(publicId);
		expect(card.daily).toEqual({ number: share!.number, tiles: share!.tiles });
		expect(JSON.stringify(card)).not.toContain(secret);

		await expect(
			service().getDailyShare(event(rival), { sessionId: session.id })
		).rejects.toMatchObject({ status: 404 });
		await expect(
			service().getDailyShare(event(null, randomUUID()), { sessionId: session.id })
		).rejects.toMatchObject({ status: 404 });
		await expect(
			service().getDailyShare(event(null), { sessionId: session.id })
		).rejects.toMatchObject({ status: 401 });
	});

	it('serves a guest owner without a percentile', async () => {
		const guestToken = randomUUID();
		const { session } = await play({ guestToken });

		const share = await service().getDailyShare(event(null, guestToken), {
			sessionId: session.id
		});

		expect(share).toMatchObject({ streak: 1, percentile: null });
		await expect(
			service().getDailyShare(event(null, randomUUID()), { sessionId: session.id })
		).rejects.toMatchObject({ status: 404 });
	});

	it('is only for the official daily', async () => {
		const owner = await createPlayer();
		const standard = await play({ userId: owner, challengeType: 'standard' });
		await expect(
			service().getDailyShare(event(owner), { sessionId: standard.session.id })
		).rejects.toMatchObject({ status: 400 });

		const extra = await play({ userId: owner, isOfficial: false });
		await expect(
			service().getDailyShare(event(owner), { sessionId: extra.session.id })
		).resolves.toBeNull();
	});
});
