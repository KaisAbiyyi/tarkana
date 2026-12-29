import { describe, expect, it, vi } from 'vitest';
import { createSubmitAnswerService } from './submit-answer-service';

vi.mock('$lib/server/analytics/analytics-service', async () => {
	const { createAnalyticsServiceFake } = await import('$lib/server/analytics/test-fakes');
	const fake = createAnalyticsServiceFake();
	return { getAnalyticsService: () => fake };
});
import {
	createFakeEvent,
	createFakeUser,
	createProfile,
	createProfileRepositoryFake
} from '$lib/server/test/fakes';
import {
	createChallengeSession,
	createSessionQuestion,
	createSessionRepositoryFake
} from './test-fakes';

describe('submit answer service', () => {
	it('validates the answer server-side and returns the next safe question', async () => {
		const profile = createProfile();
		const session = createChallengeSession({ userId: profile.id });
		const firstQuestion = createSessionQuestion({ sessionId: session.id, orderIndex: 0 });
		const secondQuestion = createSessionQuestion({
			id: '22222222-2222-4222-8222-222222222222',
			sessionId: session.id,
			orderIndex: 1
		});
		const repository = createSessionRepositoryFake({
			session,
			questions: [firstQuestion, secondQuestion]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(profile),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		const result = await service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
			sessionId: session.id,
			sessionQuestionId: firstQuestion.id,
			selectedAnswer: firstQuestion.correctAnswer,
			timeSpentSeconds: 5
		});

		expect(result).toMatchObject({ isCorrect: true, scoreEarned: 150, isComplete: false });
		expect(result.nextQuestion).not.toHaveProperty('correctAnswer');
	});

	it('returns the stored outcome for an already answered question', async () => {
		const profile = createProfile();
		const session = createChallengeSession({ userId: profile.id });
		const question = createSessionQuestion({ sessionId: session.id });
		const repository = createSessionRepositoryFake({
			session,
			questions: [question],
			answers: [
				{
					id: '33333333-3333-4333-8333-333333333333',
					sessionQuestionId: question.id,
					userId: profile.id,
					selectedAnswer: question.correctAnswer,
					isCorrect: true,
					timeSpentSeconds: 5,
					scoreEarned: 150,
					createdAt: new Date()
				}
			]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(profile),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		const result = await service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
			sessionId: session.id,
			sessionQuestionId: question.id,
			selectedAnswer: question.choices[1]!,
			timeSpentSeconds: 5
		});

		expect(result).toEqual({
			isCorrect: true,
			scoreEarned: 150,
			isComplete: true,
			nextQuestion: null
		});
		expect(await repository.listSessionAnswers(session.id)).toHaveLength(1);
	});

	it('computes correctness from the stored answer only', async () => {
		const profile = createProfile();
		const session = createChallengeSession({ userId: profile.id });
		const question = createSessionQuestion({ sessionId: session.id, correctAnswer: '4' });
		const repository = createSessionRepositoryFake({
			session,
			questions: [question]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(profile),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		const result = await service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
			sessionId: session.id,
			sessionQuestionId: question.id,
			selectedAnswer: '5',
			timeSpentSeconds: 5
		});

		expect(result.isCorrect).toBe(false);
		expect(result.scoreEarned).toBe(0);
	});

	it('rejects answers that are not one of the server-issued choices', async () => {
		const profile = createProfile();
		const session = createChallengeSession({ userId: profile.id });
		const question = createSessionQuestion({
			sessionId: session.id,
			choices: ['4', '5', '6', '7']
		});
		const repository = createSessionRepositoryFake({
			session,
			questions: [question]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(profile),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		await expect(
			service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
				sessionId: session.id,
				sessionQuestionId: question.id,
				selectedAnswer: '999',
				timeSpentSeconds: 5
			})
		).rejects.toMatchObject({ status: 400 });
	});

	it('computes elapsed time from server timestamps instead of trusting the client', async () => {
		const profile = createProfile();
		const session = createChallengeSession({
			userId: profile.id,
			createdAt: new Date('2026-01-01T00:00:00.000Z')
		});
		const question = createSessionQuestion({
			sessionId: session.id,
			timeLimitSeconds: 20
		});
		const repository = createSessionRepositoryFake({
			session,
			questions: [question]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(profile),
			() => new Date('2026-01-01T00:00:15.000Z')
		);

		const result = await service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
			sessionId: session.id,
			sessionQuestionId: question.id,
			selectedAnswer: question.correctAnswer,
			timeSpentSeconds: 0
		});

		expect(result.scoreEarned).toBe(110);
		expect(await repository.findAnswerForQuestion(question.id, profile.id)).toMatchObject({
			timeSpentSeconds: 15
		});
	});

	it('accepts answers from guest sessions with matching guest token', async () => {
		const guestToken = 'guest-token-123456789012345678901234567890123456789012345678901234567890';
		const session = createChallengeSession({ userId: null, guestToken });
		const question = createSessionQuestion({ sessionId: session.id, orderIndex: 0 });
		const repository = createSessionRepositoryFake({
			session,
			questions: [question]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(null),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		const event = createFakeEvent(null, { tarkana_guest_token: guestToken });
		const result = await service.submit(event, {
			sessionId: session.id,
			sessionQuestionId: question.id,
			selectedAnswer: question.correctAnswer,
			timeSpentSeconds: 5
		});

		expect(result).toMatchObject({ isCorrect: true, scoreEarned: 150, isComplete: true });
	});

	it('rejects guest submissions when guest token is missing or mismatched', async () => {
		const guestToken = 'guest-token-123456789012345678901234567890123456789012345678901234567890';
		const session = createChallengeSession({ userId: null, guestToken });
		const question = createSessionQuestion({ sessionId: session.id, orderIndex: 0 });
		const repository = createSessionRepositoryFake({
			session,
			questions: [question]
		});
		const service = createSubmitAnswerService(
			repository,
			createProfileRepositoryFake(null),
			() => new Date('2026-01-01T00:00:05.000Z')
		);

		await expect(
			service.submit(createFakeEvent(null), {
				sessionId: session.id,
				sessionQuestionId: question.id,
				selectedAnswer: question.correctAnswer,
				timeSpentSeconds: 5
			})
		).rejects.toMatchObject({ status: 401 });

		await expect(
			service.submit(createFakeEvent(null, { tarkana_guest_token: 'wrong-token' }), {
				sessionId: session.id,
				sessionQuestionId: question.id,
				selectedAnswer: question.correctAnswer,
				timeSpentSeconds: 5
			})
		).rejects.toMatchObject({ status: 404 });
	});

	describe('no-answer (timeout) submissions', () => {
		const startedAt = new Date('2026-01-01T00:00:00.000Z');

		function setup(msAfterStart: number) {
			const profile = createProfile();
			const session = createChallengeSession({ userId: profile.id, createdAt: startedAt });
			const question = createSessionQuestion({ sessionId: session.id, timeLimitSeconds: 20 });
			const repository = createSessionRepositoryFake({ session, questions: [question] });
			const service = createSubmitAnswerService(
				repository,
				createProfileRepositoryFake(profile),
				() => new Date(startedAt.getTime() + msAfterStart)
			);
			const submit = () =>
				service.submit(createFakeEvent(createFakeUser({ id: profile.id })), {
					sessionId: session.id,
					sessionQuestionId: question.id,
					selectedAnswer: null,
					timeSpentSeconds: 20
				});
			const stored = () => repository.findAnswerForQuestion(question.id, profile.id);
			return { submit, stored };
		}

		// Elapsed time is rounded up, so the last second of the limit already counts as
		// expired: a chosen answer is scored as too late from the same instant.
		it.each([19_001, 20_000, 3_600_000])(
			'records it as incorrect with no score %i ms after the start',
			async (msAfterStart) => {
				const { submit, stored } = setup(msAfterStart);

				await expect(submit()).resolves.toMatchObject({
					isCorrect: false,
					scoreEarned: 0,
					isComplete: true,
					nextQuestion: null
				});
				await expect(stored()).resolves.toMatchObject({
					selectedAnswer: '',
					isCorrect: false,
					scoreEarned: 0,
					timeSpentSeconds: 20
				});
			}
		);

		it.each([0, 5_000, 19_000])(
			'rejects it as retryable and records nothing %i ms after the start',
			async (msAfterStart) => {
				const { submit, stored } = setup(msAfterStart);

				await expect(submit()).rejects.toMatchObject({ status: 409, code: 'time_not_elapsed' });
				await expect(stored()).resolves.toBeNull();
			}
		);
	});
});
