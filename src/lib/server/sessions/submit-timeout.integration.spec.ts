import { randomUUID } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { createDb } from '$lib/server/db';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDuelRepository } from '$lib/server/db/repositories/duel-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import { challengeDuels, challengeSessions, dailyChallenges } from '$lib/server/db/schema';
import { createDuelService } from '$lib/server/duel/duel-service';
import { createActiveChallengeService } from './active-challenge-service';
import { createFinishChallengeService } from './finish-challenge-service';
import { createStartChallengeService } from './start-challenge-service';
import { createSubmitAnswerService } from './submit-answer-service';

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : undefined);

function guest(): RequestEvent {
	const jar = new Map<string, string>();
	return {
		cookies: {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => void jar.set(name, value),
			delete: (name: string) => void jar.delete(name)
		},
		locals: { locale: 'en', getUser: async () => null },
		url: new URL('http://localhost/'),
		request: new Request('http://localhost/')
	} as unknown as RequestEvent;
}

describe.skipIf(!dbUrl)('Timed-out questions against the database', () => {
	const db = createDb(dbUrl ?? 'postgresql://localhost/unused');
	const sessions = createSessionRepository(db);
	const profiles = createProfileRepository(db);
	const daily = createDailyRepository(db);
	const duels = createDuelRepository(db);

	const start = createStartChallengeService(sessions, profiles);
	const submit = createSubmitAnswerService(sessions, profiles);
	// A server clock that is past every time limit.
	const lateSubmit = createSubmitAnswerService(
		sessions,
		profiles,
		() => new Date(Date.now() + 3_600_000)
	);
	const active = createActiveChallengeService(sessions, profiles);
	const finish = createFinishChallengeService(sessions, profiles, daily, duels);
	const dailyService = createDailyChallengeService(daily, sessions, profiles);
	const duelService = createDuelService(duels, sessions, profiles);

	const dailyDate = `2002-01-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
	const sessionIds: string[] = [];
	let duelSourceId: string | undefined;

	afterAll(async () => {
		if (duelSourceId) {
			await db.delete(challengeDuels).where(eq(challengeDuels.creatorSessionId, duelSourceId));
		}
		if (sessionIds.length > 0) {
			await db.delete(challengeSessions).where(inArray(challengeSessions.id, sessionIds));
		}
		await db.delete(dailyChallenges).where(eq(dailyChallenges.challengeDate, dailyDate));
		await db.$client.end();
	});

	/** Lets every question expire, resuming before each one, then reads the review. */
	async function expireAll(event: RequestEvent, sessionId: string, total: number) {
		for (let index = 0; index < total; index += 1) {
			const resumed = await active.getActive(event);
			expect(resumed.currentQuestion?.orderIndex).toBe(index);
			const input = {
				sessionId,
				sessionQuestionId: resumed.currentQuestion!.sessionQuestionId,
				selectedAnswer: null,
				timeSpentSeconds: resumed.currentQuestion!.timeLimitSeconds
			};

			await expect(submit.submit(event, input)).rejects.toMatchObject({
				code: 'time_not_elapsed'
			});
			const result = await lateSubmit.submit(event, input);

			expect(result).toMatchObject({ isCorrect: false, scoreEarned: 0 });
			expect(result.isComplete).toBe(index === total - 1);
			await expect(lateSubmit.submit(event, input)).rejects.toMatchObject({ status: 409 });
		}

		const finished = await finish.finish(event, { sessionId });
		expect(finished).toMatchObject({ totalScore: 0, correctAnswers: 0 });
		expect(finished.review).toHaveLength(total);
		for (const item of finished.review) {
			expect(item).toMatchObject({ selectedAnswer: null, isCorrect: false, scoreEarned: 0 });
		}
	}

	it('normal session', async () => {
		const event = guest();
		const started = await start.start(event, { challengeType: 'quick', seed: randomUUID() });
		sessionIds.push(started.sessionId);

		await expireAll(event, started.sessionId, started.totalQuestions);
	});

	it('daily session', async () => {
		const event = guest();
		const started = await dailyService.start(event, dailyDate);
		sessionIds.push(started.sessionId);

		await expireAll(event, started.sessionId, started.totalQuestions);
	});

	it('duel session', async () => {
		const creator = guest();
		const source = await start.start(creator, { challengeType: 'quick', seed: randomUUID() });
		duelSourceId = source.sessionId;
		sessionIds.push(source.sessionId);
		await expireAll(creator, source.sessionId, source.totalQuestions);
		await db
			.update(challengeSessions)
			.set({ isSuspicious: false })
			.where(eq(challengeSessions.id, source.sessionId));

		const { publicId } = await duelService.createDuel(creator, { sessionId: source.sessionId });
		const opponent = guest();
		const accepted = await duelService.acceptDuel(opponent, publicId);
		sessionIds.push(accepted.sessionId!);

		await expireAll(opponent, accepted.sessionId!, source.totalQuestions);
	});
});
