import { randomUUID } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { QUESTION_TYPES } from '$lib/shared/constants/challenge';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { createDb } from '$lib/server/db';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDuelRepository } from '$lib/server/db/repositories/duel-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import {
	challengeDuels,
	challengeSessions,
	dailyChallenges,
	sessionQuestions,
	type SessionQuestion
} from '$lib/server/db/schema';
import { createDuelService } from '$lib/server/duel/duel-service';
import { createActiveChallengeService } from './active-challenge-service';
import { createFinishChallengeService } from './finish-challenge-service';
import { createStartChallengeService } from './start-challenge-service';
import { createSubmitAnswerService } from './submit-answer-service';

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : undefined);

/** A guest browser: the services only need cookies, locals and the URL. */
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

describe.skipIf(!dbUrl)('Active question responses', () => {
	const db = createDb(dbUrl ?? 'postgresql://localhost/unused');
	const sessions = createSessionRepository(db);
	const profiles = createProfileRepository(db);
	const daily = createDailyRepository(db);
	const duels = createDuelRepository(db);

	const start = createStartChallengeService(sessions, profiles);
	const submit = createSubmitAnswerService(sessions, profiles);
	const active = createActiveChallengeService(sessions, profiles);
	const finish = createFinishChallengeService(sessions, profiles, daily, duels);
	const dailyService = createDailyChallengeService(daily, sessions, profiles);
	const duelService = createDuelService(duels, sessions, profiles);

	const dailyDate = `2001-01-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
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

	async function storedQuestions(sessionId: string) {
		const rows = await db
			.select()
			.from(sessionQuestions)
			.where(eq(sessionQuestions.sessionId, sessionId));
		return new Map(rows.map((row) => [row.id, row]));
	}

	/** Checks one serialized question against its stored row, field by field. */
	function expectClientQuestion(
		payload: Record<string, unknown>,
		row: SessionQuestion,
		options: { memoryFields: boolean } = { memoryFields: true }
	) {
		const { choices, prompt, metadata, ...rest } = payload;
		const { memorize, ...otherMetadata } = metadata as Record<string, unknown>;
		const hasMemoryFields = options.memoryFields && row.questionType === 'memory_pattern';

		expect(choices).toEqual(row.choices);
		expect(prompt).toBe(row.prompt);
		expect(memorize).toEqual(hasMemoryFields ? row.metadata.memorize : undefined);
		expect(otherMetadata).toStrictEqual(
			hasMemoryFields ? { revealSeconds: row.metadata.revealSeconds } : {}
		);
		// Exact equality: no other key, and no value that differs from the column it names.
		expect(rest).toStrictEqual({
			sessionQuestionId: row.id,
			categoryId: row.categoryId,
			questionType: row.questionType,
			difficultyScore: row.difficultyScore,
			timeLimitSeconds: row.timeLimitSeconds,
			orderIndex: row.orderIndex
		});
		for (const value of Object.values(rest)) {
			expect(value).not.toBe(row.correctAnswer);
		}
		if (row.generatedSeed) {
			expect(JSON.stringify([rest, otherMetadata])).not.toContain(row.generatedSeed);
		}
	}

	const serialize = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

	/** Answers every question, checking each active and next-question response on the way. */
	async function playThrough(event: RequestEvent, sessionId: string, memoryFields = true) {
		const rows = await storedQuestions(sessionId);
		const seenTypes = new Set<string>();

		for (let answered = 0; answered < rows.size; answered += 1) {
			const current = serialize(await active.getActive(event));
			expect(Object.keys(current).sort()).toEqual([
				'challengeType',
				'currentQuestion',
				'hasActive',
				'isComplete',
				'isGuest',
				'sessionId',
				'totalQuestions'
			]);
			const question = current.currentQuestion!;
			const row = rows.get(question.sessionQuestionId)!;
			expectClientQuestion(question, row, { memoryFields });
			seenTypes.add(row.questionType);

			const result = serialize(
				await submit.submit(event, {
					sessionId,
					sessionQuestionId: row.id,
					selectedAnswer: row.choices[0]!,
					timeSpentSeconds: 1
				})
			);
			expect(Object.keys(result).sort()).toEqual([
				'isComplete',
				'isCorrect',
				'nextQuestion',
				'scoreEarned'
			]);
			if (result.nextQuestion) {
				const next = rows.get(result.nextQuestion.sessionQuestionId)!;
				expectClientQuestion(result.nextQuestion, next, { memoryFields });
			}
		}

		return seenTypes;
	}

	it.each(QUESTION_TYPES)('start, active and submit for %s', async (selectedMode) => {
		const event = guest();
		const started = serialize(
			await start.start(event, { challengeType: 'quick', selectedMode, seed: randomUUID() })
		);
		sessionIds.push(started.sessionId);

		expect(Object.keys(started).sort()).toEqual([
			'currentQuestion',
			'isGuest',
			'sessionId',
			'totalQuestions'
		]);
		const rows = await storedQuestions(started.sessionId);
		expectClientQuestion(
			started.currentQuestion,
			rows.get(started.currentQuestion.sessionQuestionId)!
		);

		await playThrough(event, started.sessionId);
	});

	it('daily start and resume', async () => {
		const event = guest();
		const keys = ['currentQuestion', 'isGuest', 'isResumed', 'sessionId', 'totalQuestions'];

		const started = serialize(await dailyService.start(event, dailyDate));
		sessionIds.push(started.sessionId);
		const resumed = serialize(await dailyService.start(event, dailyDate));

		expect(resumed.isResumed).toBe(true);
		const rows = await storedQuestions(started.sessionId);
		for (const response of [started, resumed]) {
			expect(Object.keys(response).sort()).toEqual(keys);
			expectClientQuestion(
				response.currentQuestion,
				rows.get(response.currentQuestion.sessionQuestionId)!
			);
		}

		expect([...(await playThrough(event, started.sessionId))].sort()).toEqual(
			[...QUESTION_TYPES].sort()
		);
	});

	it('duel start and resume, and the completed review', async () => {
		const creator = guest();
		const source = await start.start(creator, { challengeType: 'quick', seed: randomUUID() });
		duelSourceId = source.sessionId;
		sessionIds.push(source.sessionId);
		await playThrough(creator, source.sessionId);
		// Keep the source eligible for a duel however fast the test answered.
		const finished = serialize(await finish.finish(creator, { sessionId: source.sessionId }));
		await db
			.update(challengeSessions)
			.set({ isSuspicious: false })
			.where(eq(challengeSessions.id, source.sessionId));

		for (const item of finished.review) {
			expect(item).toHaveProperty('correctAnswer');
			expect(item).not.toHaveProperty('metadata');
			expect(item).not.toHaveProperty('generatedSeed');
		}

		const { publicId } = await duelService.createDuel(creator, { sessionId: source.sessionId });
		const opponent = guest();
		const started = serialize(await duelService.acceptDuel(opponent, publicId));
		sessionIds.push(started.sessionId);
		const resumed = serialize(await duelService.acceptDuel(opponent, publicId));

		expect([started.status, resumed.status]).toEqual(['started', 'resumed']);
		const rows = await storedQuestions(started.sessionId);
		for (const response of [started, resumed]) {
			expect(Object.keys(response).sort()).toEqual([
				'currentQuestion',
				'isResumed',
				'questions',
				'sessionId',
				'status'
			]);
			expect(response.questions).toHaveLength(rows.size);
			for (const question of [response.currentQuestion!, ...response.questions!]) {
				// Duel snapshots are stored without metadata.
				expectClientQuestion(question, rows.get(question.sessionQuestionId)!, {
					memoryFields: false
				});
			}
		}
	});
});
