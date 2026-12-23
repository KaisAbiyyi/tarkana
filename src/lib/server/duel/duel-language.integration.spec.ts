import { randomUUID } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Locale } from '$lib/i18n';
import { createDb } from '$lib/server/db';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDuelRepository } from '$lib/server/db/repositories/duel-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import {
	challengeDuels,
	challengeSessions,
	sessionQuestions,
	type SessionQuestion
} from '$lib/server/db/schema';
import { createActiveChallengeService } from '$lib/server/sessions/active-challenge-service';
import { createFinishChallengeService } from '$lib/server/sessions/finish-challenge-service';
import { createStartChallengeService } from '$lib/server/sessions/start-challenge-service';
import { createSubmitAnswerService } from '$lib/server/sessions/submit-answer-service';
import { createDuelService } from './duel-service';

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : undefined);

/** A guest browser set to one language. */
function guest(locale: Locale) {
	const jar = new Map<string, string>();
	const locals = { locale, getUser: async () => null };
	const event = {
		cookies: {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => void jar.set(name, value),
			delete: (name: string) => void jar.delete(name)
		},
		locals,
		url: new URL('http://localhost/'),
		request: new Request('http://localhost/')
	} as unknown as RequestEvent;
	return { event, locals };
}

describe.skipIf(!dbUrl)('Duel content language', () => {
	const db = createDb(dbUrl ?? 'postgresql://localhost/unused');
	const sessions = createSessionRepository(db);
	const profiles = createProfileRepository(db);
	const duels = createDuelRepository(db);

	const start = createStartChallengeService(sessions, profiles);
	// A stopped clock: every answer takes the same server time, so scores are comparable.
	const submit = createSubmitAnswerService(sessions, profiles, () => new Date(0));
	const active = createActiveChallengeService(sessions, profiles);
	const finish = createFinishChallengeService(sessions, profiles, createDailyRepository(db), duels);
	const duelService = createDuelService(duels, sessions, profiles);

	const sessionIds: string[] = [];

	afterAll(async () => {
		if (sessionIds.length > 0) {
			await db.delete(challengeDuels).where(inArray(challengeDuels.creatorSessionId, sessionIds));
			await db.delete(challengeSessions).where(inArray(challengeSessions.id, sessionIds));
		}
		await db.$client.end();
	});

	const storedQuestions = (sessionId: string) =>
		db
			.select()
			.from(sessionQuestions)
			.where(eq(sessionQuestions.sessionId, sessionId))
			.orderBy(sessionQuestions.orderIndex);

	/** Every other question right, by stored value. */
	const pick = (row: SessionQuestion, index: number) =>
		index % 2 === 0 ? row.correctAnswer : row.choices.find((c) => c !== row.correctAnswer)!;

	async function answerAll(event: RequestEvent, sessionId: string) {
		const results = [];
		const nextQuestions = [];
		for (const [index, row] of (await storedQuestions(sessionId)).entries()) {
			const result = await submit.submit(event, {
				sessionId,
				sessionQuestionId: row.id,
				selectedAnswer: pick(row, index),
				timeSpentSeconds: 1
			});
			results.push([result.isCorrect, result.scoreEarned]);
			if (result.nextQuestion) nextQuestions.push(result.nextQuestion);
		}
		return { results, nextQuestions };
	}

	it.each<[Locale, Locale]>([
		['en', 'id'],
		['id', 'en'],
		['ja', 'es'],
		['es', 'ja'],
		['de', 'ar']
	])('shows a duel made in %s to a participant in %s', async (creatorLocale, locale) => {
		const creator = guest(creatorLocale);
		const source = await start.start(creator.event, {
			challengeType: 'standard',
			seed: randomUUID()
		});
		sessionIds.push(source.sessionId);
		const creatorPlay = await answerAll(creator.event, source.sessionId);
		await finish.finish(creator.event, { sessionId: source.sessionId });
		await db
			.update(challengeSessions)
			.set({ isSuspicious: false })
			.where(eq(challengeSessions.id, source.sessionId));
		const { publicId } = await duelService.createDuel(creator.event, {
			sessionId: source.sessionId
		});
		const snapshot = structuredClone((await duels.findDuelByPublicId(publicId))!.puzzleSnapshot);

		const opponent = guest(locale);
		const started = await duelService.acceptDuel(opponent.event, publicId);
		sessionIds.push(started.sessionId);
		const resumed = await duelService.acceptDuel(opponent.event, publicId);
		expect(resumed.status).toBe('resumed');
		expect(resumed.questions).toEqual(started.questions);
		expect(resumed.currentQuestion).toEqual(started.currentQuestion);
		expect((await active.getActive(opponent.event)).currentQuestion).toEqual(
			started.currentQuestion
		);

		const rows = await storedQuestions(started.sessionId);
		const shown = started.questions!;
		shown.forEach((question, index) => {
			const stored = snapshot[index]!;
			expect(question.prompt).not.toBe(stored.prompt);
			expect(question.choices).toEqual(stored.choices);
			// The participant's session keeps the creator's text.
			expect(rows[index]!.prompt).toBe(stored.prompt);
			expect(rows[index]!.explanation).toBe(stored.explanation);
			if (stored.questionType === 'mini_deduction') {
				expect(question.choiceLabels).toHaveLength(stored.choices.length);
			}
		});

		const play = await answerAll(opponent.event, started.sessionId);
		expect(play.results).toEqual(creatorPlay.results);
		expect(play.nextQuestions).toEqual(shown.slice(1));

		const finished = await finish.finish(opponent.event, { sessionId: started.sessionId });
		finished.review.forEach((item, index) => {
			const stored = snapshot[index]!;
			expect(item.prompt).toBe(shown[index]!.prompt);
			expect(item.explanation).not.toBe(stored.explanation);
			expect(item.choiceLabels).toEqual(shown[index]!.choiceLabels);
			expect(item.correctAnswer).toBe(stored.correctAnswer);
		});

		// The same participant after switching to the creator's language reads the stored text.
		opponent.locals.locale = creatorLocale;
		const switched = await finish.finish(opponent.event, { sessionId: started.sessionId });
		expect(switched.review.map((item) => [item.prompt, item.explanation])).toEqual(
			snapshot.map((stored) => [stored.prompt, stored.explanation])
		);

		const view = await duelService.getDuelPublicView(opponent.event, publicId);
		expect(view).toMatchObject({ state: 'completed', outcome: 'draw' });
		expect((await duels.findDuelByPublicId(publicId))!.puzzleSnapshot).toEqual(snapshot);
	});
});
