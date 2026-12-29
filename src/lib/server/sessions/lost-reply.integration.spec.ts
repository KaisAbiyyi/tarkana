import { randomUUID } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { createDb } from '$lib/server/db';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDuelRepository } from '$lib/server/db/repositories/duel-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import {
	challengeDuels,
	challengeSessions,
	dailyChallengeAttempts,
	dailyChallenges,
	sessionAnswers,
	sessionQuestions,
	usersProfile
} from '$lib/server/db/schema';
import { createDuelService } from '$lib/server/duel/duel-service';
import { createActiveChallengeService } from './active-challenge-service';
import { createFinishChallengeService } from './finish-challenge-service';
import { createStartChallengeService } from './start-challenge-service';
import { createSubmitAnswerService } from './submit-answer-service';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('$lib/server/analytics/analytics-service', () => ({
	getAnalyticsService: () => ({ track })
}));

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ||
	process.env.DATABASE_URL?.includes('127.0.0.1')
		? process.env.DATABASE_URL
		: undefined);

type Kind = 'quick' | 'daily' | 'duel';

describe.skipIf(!dbUrl)('Lost answer replies against the database', () => {
	const db = createDb(dbUrl ?? 'postgresql://localhost/unused');
	const sessions = createSessionRepository(db);
	const profiles = createProfileRepository(db);
	const daily = createDailyRepository(db);
	const duels = createDuelRepository(db);

	const start = createStartChallengeService(sessions, profiles);
	const submit = createSubmitAnswerService(sessions, profiles);
	const active = createActiveChallengeService(sessions, profiles);
	// Far enough ahead that a finished-but-unsaved round would count as stale.
	const laterActive = createActiveChallengeService(
		sessions,
		profiles,
		() => new Date(Date.now() + 48 * 3_600_000)
	);
	const finish = createFinishChallengeService(sessions, profiles, daily, duels);
	const dailyService = createDailyChallengeService(daily, sessions, profiles);
	const duelService = createDuelService(duels, sessions, profiles);

	const dailyDate = `2003-01-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
	const sessionIds: string[] = [];
	const userIds: string[] = [];
	const duelSourceIds: string[] = [];

	afterAll(async () => {
		if (duelSourceIds.length > 0) {
			await db
				.delete(challengeDuels)
				.where(inArray(challengeDuels.creatorSessionId, duelSourceIds));
		}
		if (sessionIds.length > 0) {
			await db.delete(challengeSessions).where(inArray(challengeSessions.id, sessionIds));
		}
		await db.delete(dailyChallenges).where(eq(dailyChallenges.challengeDate, dailyDate));
		if (userIds.length > 0) {
			await db.delete(usersProfile).where(inArray(usersProfile.id, userIds));
		}
		await db.$client.end();
	});

	async function player(signedIn: boolean): Promise<RequestEvent> {
		const jar = new Map<string, string>();
		let user: { id: string; email: string } | null = null;
		if (signedIn) {
			const id = randomUUID();
			userIds.push(id);
			await db.insert(usersProfile).values({
				id,
				name: `lost-${id.slice(0, 8)}`,
				displayName: `lost-${id.slice(0, 8)}`
			});
			user = { id, email: `${id}@example.test` };
		}
		return {
			cookies: {
				get: (name: string) => jar.get(name),
				set: (name: string, value: string) => void jar.set(name, value),
				delete: (name: string) => void jar.delete(name)
			},
			locals: { locale: 'en', getUser: async () => user },
			url: new URL('http://localhost/'),
			request: new Request('http://localhost/')
		} as unknown as RequestEvent;
	}

	async function begin(kind: Kind, event: RequestEvent): Promise<string> {
		if (kind === 'daily') {
			const started = await dailyService.start(event, dailyDate);
			sessionIds.push(started.sessionId);
			return started.sessionId;
		}
		if (kind === 'quick') {
			const started = await start.start(event, { challengeType: 'quick', seed: randomUUID() });
			sessionIds.push(started.sessionId);
			return started.sessionId;
		}
		const creator = await player(false);
		const sourceId = await begin('quick', creator);
		duelSourceIds.push(sourceId);
		for (const row of await rowsOf(sourceId)) {
			await submit.submit(creator, inputFor(sourceId, row.id, row.correctAnswer));
		}
		await finish.finish(creator, { sessionId: sourceId });
		await db
			.update(challengeSessions)
			.set({ isSuspicious: false })
			.where(eq(challengeSessions.id, sourceId));
		const { publicId } = await duelService.createDuel(creator, { sessionId: sourceId });
		const accepted = await duelService.acceptDuel(event, publicId);
		sessionIds.push(accepted.sessionId!);
		return accepted.sessionId!;
	}

	const rowsOf = (sessionId: string) =>
		db
			.select()
			.from(sessionQuestions)
			.where(eq(sessionQuestions.sessionId, sessionId))
			.orderBy(sessionQuestions.orderIndex);

	const answersOf = (questionId: string) =>
		db.select().from(sessionAnswers).where(eq(sessionAnswers.sessionQuestionId, questionId));

	const inputFor = (sessionId: string, sessionQuestionId: string, selectedAnswer: string) => ({
		sessionId,
		sessionQuestionId,
		selectedAnswer,
		timeSpentSeconds: 1
	});

	const answeredEvents = () =>
		(track.mock.calls as unknown as [{ event: string }][]).filter(
			([call]) => call.event === 'question_answered'
		).length;

	describe.each([
		['guest', false],
		['signed-in', true]
	])('%s', (_name, signedIn) => {
		it.each<Kind>(['quick', 'daily', 'duel'])(
			'%s: retries and double submits keep the stored outcome through the last question',
			async (kind) => {
				const event = await player(signedIn);
				const sessionId = await begin(kind, event);
				const rows = await rowsOf(sessionId);

				for (const [index, row] of rows.entries()) {
					const wrong = row.choices.find((choice) => choice !== row.correctAnswer)!;
					const before = answeredEvents();
					// Two requests race: one row, one event, the same outcome.
					const [first, second] = await Promise.all([
						submit.submit(event, inputFor(sessionId, row.id, row.correctAnswer)),
						submit.submit(event, inputFor(sessionId, row.id, row.correctAnswer))
					]);
					const stored = await answersOf(row.id);
					expect(stored).toHaveLength(1);
					expect(second).toEqual(first);

					// A retry with another choice changes nothing.
					const retry = await submit.submit(event, inputFor(sessionId, row.id, wrong));
					expect(retry).toEqual(first);
					expect(await answersOf(row.id)).toEqual(stored);
					expect(answeredEvents()).toBe(before + 1);
					expect(retry.isComplete).toBe(index === rows.length - 1);
				}

				// Every answer is saved, the round is not finished: it is offered again, even days later.
				expect(await laterActive.getActive(event)).toMatchObject({
					isComplete: true,
					sessionId
				});

				const finished = await finish.finish(event, { sessionId });
				const again = await finish.finish(event, { sessionId });
				expect(again.totalScore).toBe(finished.totalScore);
				expect(again.ratingAfter).toBe(finished.ratingAfter);
				expect((await active.getActive(event)).hasActive).toBe(false);
				if (kind === 'daily') {
					const [attempt] = await db
						.select()
						.from(dailyChallengeAttempts)
						.where(eq(dailyChallengeAttempts.sessionId, sessionId));
					expect(attempt?.status).toBe('completed');
				}
				if (kind === 'duel') expect(finished.duelPublicId).toBeTruthy();

				// The reply to the last answer can also be retried after the round was finished.
				const last = rows.at(-1)!;
				expect(
					await submit.submit(event, inputFor(sessionId, last.id, last.correctAnswer))
				).toMatchObject({ isComplete: true });
			}
		);

		it('refuses another player, for new and answered questions', async () => {
			const owner = await player(signedIn);
			const sessionId = await begin('quick', owner);
			const [first] = await rowsOf(sessionId);
			const input = inputFor(sessionId, first!.id, first!.correctAnswer);
			const stranger = await player(signedIn);
			await begin('quick', stranger);

			await expect(submit.submit(stranger, input)).rejects.toMatchObject({ status: 404 });
			await submit.submit(owner, input);
			await expect(submit.submit(stranger, input)).rejects.toMatchObject({ status: 404 });
		});
	});
});
