import type { RequestEvent } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { LOCALES, type Locale } from '$lib/i18n';
import { createDb } from '$lib/server/db';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { createDuelRepository } from '$lib/server/db/repositories/duel-repository';
import { createProfileRepository } from '$lib/server/db/repositories/profile-repository';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';
import { challengeSessions, dailyChallenges, sessionQuestions } from '$lib/server/db/schema';
import { createActiveChallengeService } from '$lib/server/sessions/active-challenge-service';
import { createFinishChallengeService } from '$lib/server/sessions/finish-challenge-service';
import { createSubmitAnswerService } from '$lib/server/sessions/submit-answer-service';
import { createDailyChallengeService } from './daily-challenge-service';

const dbUrl =
	process.env.TEST_DATABASE_URL ||
	(process.env.DATABASE_URL?.includes('localhost') ? process.env.DATABASE_URL : undefined);

/** A guest browser whose language can be switched between requests. */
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

describe.skipIf(!dbUrl)('Daily content language', () => {
	const db = createDb(dbUrl ?? 'postgresql://localhost/unused');
	const sessions = createSessionRepository(db);
	const profiles = createProfileRepository(db);
	const dailies = createDailyRepository(db);

	const daily = createDailyChallengeService(dailies, sessions, profiles);
	// A stopped clock: every answer takes the same server time, so scores are comparable.
	const submit = createSubmitAnswerService(sessions, profiles, () => new Date(0));
	const active = createActiveChallengeService(sessions, profiles);
	const finish = createFinishChallengeService(
		sessions,
		profiles,
		dailies,
		createDuelRepository(db)
	);

	const dailyDate = `2001-02-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
	const sessionIds: string[] = [];

	afterAll(async () => {
		if (sessionIds.length > 0) {
			await db.delete(challengeSessions).where(inArray(challengeSessions.id, sessionIds));
		}
		await db.delete(dailyChallenges).where(eq(dailyChallenges.challengeDate, dailyDate));
		await db.$client.end();
	});

	/**
	 * Plays the day's challenge in `locale`, getting every other question right. `locales` lets the
	 * language change between questions.
	 */
	async function play(locale: Locale, locales: (index: number) => Locale = () => locale) {
		const player = guest(locale);
		const started = await daily.start(player.event, dailyDate);
		sessionIds.push(started.sessionId);
		const rows = await db
			.select()
			.from(sessionQuestions)
			.where(eq(sessionQuestions.sessionId, started.sessionId))
			.orderBy(sessionQuestions.orderIndex);
		const snapshot = (await daily.getOrCreateDailyChallenge(dailyDate)).puzzleSnapshot;
		const seed = (await daily.getOrCreateDailyChallenge(dailyDate)).seed;

		const shown = [];
		const results = [];
		const payloads: unknown[] = [started];
		let delivered = started.currentQuestion;
		for (const [index, row] of rows.entries()) {
			player.locals.locale = locales(index);
			// The first delivery happens in the starting language; reload to get the current one.
			const resumed = (await active.getActive(player.event)).currentQuestion!;
			const restarted = await daily.start(player.event, dailyDate);
			expect(restarted.currentQuestion).toEqual(resumed);
			if (index > 0 && locales(index) === locales(index - 1)) {
				expect(delivered).toEqual(resumed);
			}
			payloads.push(resumed);
			shown.push(resumed);

			const wrong = row.choices.find((choice) => choice !== row.correctAnswer)!;
			const result = await submit.submit(player.event, {
				sessionId: started.sessionId,
				sessionQuestionId: row.id,
				selectedAnswer: index % 2 === 0 ? row.correctAnswer : wrong,
				timeSpentSeconds: 1
			});
			results.push([result.isCorrect, result.scoreEarned]);
			payloads.push(result);
			delivered = result.nextQuestion!;
		}

		const finished = await finish.finish(player.event, { sessionId: started.sessionId });
		const serialized = JSON.stringify(payloads);
		expect(serialized).not.toContain(seed);
		expect(serialized).not.toContain('generatedSeed');
		expect(serialized).not.toContain('correctAnswer');
		expect(JSON.stringify(finished)).not.toContain(seed);

		return { player, started, rows, snapshot, shown, results, finished };
	}

	it('serves the same puzzle and scoring in all 12 languages, with localized text', async () => {
		const english = await play('en');
		expect(english.results.filter(([isCorrect]) => isCorrect)).toHaveLength(5);
		expect(english.shown.map((question) => question.prompt)).toEqual(
			english.snapshot.map((question) => question.prompt)
		);

		for (const locale of LOCALES.filter((candidate) => candidate !== 'en')) {
			const played = await play(locale);

			expect(played.snapshot).toEqual(english.snapshot);
			expect(played.results).toEqual(english.results);
			expect(played.finished.totalScore).toBe(english.finished.totalScore);
			expect(played.finished.accuracy).toBe(english.finished.accuracy);

			played.snapshot.forEach((stored, index) => {
				const question = played.shown[index]!;
				const review = played.finished.review[index]!;
				const row = played.rows[index]!;

				expect(question.choices).toEqual(stored.choices);
				expect(review.choices).toEqual(stored.choices);
				expect(review.correctAnswer).toBe(stored.correctAnswer);
				// The session keeps the canonical English copy.
				expect([row.prompt, row.explanation]).toEqual([stored.prompt, stored.explanation]);

				expect(question.prompt).not.toBe(stored.prompt);
				expect(review.prompt).toBe(question.prompt);
				expect(review.explanation).not.toBe(stored.explanation);
				expect(review.choiceLabels).toEqual(question.choiceLabels);
				if (stored.questionType === 'mini_deduction') {
					expect(question.choiceLabels).toHaveLength(stored.choices.length);
				}
			});

			// Reopening the finished result in another language relabels the same answers.
			played.player.locals.locale = 'en';
			const reopened = await finish.finish(played.player.event, {
				sessionId: played.started.sessionId
			});
			expect(reopened.review.map((item) => item.prompt)).toEqual(
				english.snapshot.map((question) => question.prompt)
			);
			expect(reopened.review.map((item) => [item.selectedAnswer, item.isCorrect])).toEqual(
				played.finished.review.map((item) => [item.selectedAnswer, item.isCorrect])
			);
		}
	}, 60_000);

	it('keeps scoring when the language changes mid-session', async () => {
		const english = await play('en');
		const switching = await play('id', (index) => LOCALES[index % LOCALES.length]!);

		expect(switching.results).toEqual(english.results);
		expect(switching.finished.totalScore).toBe(english.finished.totalScore);
	});
});
