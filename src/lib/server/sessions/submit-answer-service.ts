import type { RequestEvent } from '@sveltejs/kit';
import { getOptionalProfile } from '$lib/server/auth/guards';
import { getGuestToken, hashGuestToken } from '$lib/server/sessions/guest-token';
import { answersMatch } from '$lib/server/challenge/normalization';
import {
	badRequest,
	conflict,
	forbidden,
	notFound,
	timeNotElapsed,
	unauthorized
} from '$lib/server/errors';
import {
	createProfileRepository,
	type ProfileRepository
} from '$lib/server/db/repositories/profile-repository';
import {
	createSessionRepository,
	type SessionRepository
} from '$lib/server/db/repositories/session-repository';
import { calculateQuestionScore } from '$lib/server/scoring/scoring';
import { NO_ANSWER, toActiveQuestionDto } from '$lib/server/sessions/dto';
import { presentSessionQuestion } from '$lib/server/challenge/question-localization';
import { getAnalyticsService } from '$lib/server/analytics/analytics-service';
import { getOrSetDistinctId } from '$lib/server/analytics/distinct-id';

export type SubmitAnswerInput = {
	sessionId: string;
	sessionQuestionId: string;
	/** `null` means the time limit ran out with nothing selected. */
	selectedAnswer: string | null;
	timeSpentSeconds: number;
	/** Called for a guest who owns the session, to count the request against their own quota. */
	limitGuest?: (guestTokenHash: string) => Promise<void>;
};

export type SubmitAnswerResult = {
	isCorrect: boolean;
	scoreEarned: number;
	isComplete: boolean;
	nextQuestion: ReturnType<typeof toActiveQuestionDto> | null;
};

export type SubmitAnswerService = {
	submit(event: RequestEvent, input: SubmitAnswerInput): Promise<SubmitAnswerResult>;
};

export function createSubmitAnswerService(
	sessionRepository: SessionRepository = createSessionRepository(),
	profileRepository: ProfileRepository = createProfileRepository(),
	now: () => Date = () => new Date()
): SubmitAnswerService {
	return {
		async submit(event, input) {
			validateInput(input);

			const profile = await getOptionalProfile(event, profileRepository);

			let session;
			let guestLimit: Promise<void> | undefined;
			if (profile) {
				session = await sessionRepository.findOwnedSession(input.sessionId, profile.id);
			} else {
				const guestToken = getGuestToken(event);
				if (!guestToken) {
					throw unauthorized('Unauthorized or guest token missing');
				}
				session = await sessionRepository.findGuestSession(input.sessionId, guestToken);
				if (session) guestLimit = input.limitGuest?.(hashGuestToken(guestToken));
			}

			if (!session) throw notFound('Challenge session was not found');

			// The guest quota is counted alongside the reads, so it adds no round trip of its own.
			const [, question, existingAnswer, questions, answers] = await Promise.all([
				guestLimit,
				sessionRepository.findQuestionById(input.sessionQuestionId),
				sessionRepository.findAnswerForQuestion(input.sessionQuestionId, profile?.id),
				sessionRepository.listSessionQuestions(input.sessionId),
				sessionRepository.listSessionAnswers(input.sessionId, profile?.id)
			]);

			if (session.status !== 'in_progress') throw conflict('Challenge session is not in progress');
			if (!question || question.sessionId !== session.id) {
				throw forbidden('Question does not belong to this session');
			}
			const selectedAnswer = input.selectedAnswer?.trim() ?? null;
			if (selectedAnswer !== null && !question.choices.includes(selectedAnswer)) {
				throw badRequest('Selected answer is not one of the question choices');
			}

			if (existingAnswer) throw conflict('Question is already answered');

			const answeredQuestionIds = new Set(answers.map((answer) => answer.sessionQuestionId));
			const currentQuestion = questions.find((item) => !answeredQuestionIds.has(item.id));

			if (!currentQuestion || currentQuestion.id !== question.id) {
				throw conflict('Question must be answered in order');
			}

			const timeSpentSeconds = resolveServerElapsedSeconds({
				session,
				question,
				questions,
				answers,
				now: now()
			});

			// Forfeiting is only allowed once the server's own clock says time is up, so it
			// cannot be used to skip a question.
			if (selectedAnswer === null && timeSpentSeconds < question.timeLimitSeconds) {
				throw timeNotElapsed();
			}

			const isCorrect =
				selectedAnswer !== null &&
				timeSpentSeconds < question.timeLimitSeconds &&
				answersMatch(selectedAnswer, question.correctAnswer, {
					exactSymbols: question.questionType === 'symbol_pattern'
				});
			const scoreEarned = calculateQuestionScore({
				isCorrect,
				difficultyScore: question.difficultyScore,
				timeSpentSeconds,
				timeLimitSeconds: question.timeLimitSeconds
			});

			await Promise.all([
				sessionRepository.addAnswer({
					sessionQuestionId: question.id,
					userId: profile?.id ?? null,
					selectedAnswer: selectedAnswer ?? NO_ANSWER,
					isCorrect,
					timeSpentSeconds,
					scoreEarned
				}),
				sessionRepository.touchSessionUpdatedAt(session.id)
			]);

			const nextQuestion = questions.find((item) => item.orderIndex === question.orderIndex + 1);

			try {
				const distinctId = getOrSetDistinctId(event);
				getAnalyticsService()
					.track({
						distinctId,
						userId: profile?.id ?? null,
						event: 'question_answered',
						properties: {
							session_id: session.id,
							question_index: question.orderIndex,
							question_type: question.questionType,
							is_correct: isCorrect,
							time_spent_seconds: timeSpentSeconds
						}
					})
					.catch(() => {});
			} catch {
				/* ignore */
			}

			return {
				isCorrect,
				scoreEarned,
				isComplete: !nextQuestion,
				nextQuestion: nextQuestion
					? presentSessionQuestion(
							toActiveQuestionDto(nextQuestion),
							session.challengeType,
							event.locals.locale
						)
					: null
			};
		}
	};
}

function resolveServerElapsedSeconds(input: {
	session: { createdAt: Date };
	question: { orderIndex: number; timeLimitSeconds: number };
	questions: { id: string; orderIndex: number }[];
	answers: { sessionQuestionId: string; createdAt: Date }[];
	now: Date;
}): number {
	const previousQuestion = input.questions.find(
		(question) => question.orderIndex === input.question.orderIndex - 1
	);
	const previousAnswer = previousQuestion
		? input.answers.find((answer) => answer.sessionQuestionId === previousQuestion.id)
		: null;
	const startedAt = previousAnswer?.createdAt ?? input.session.createdAt;
	const elapsedSeconds = Math.max(0, Math.ceil((input.now.getTime() - startedAt.getTime()) / 1000));

	return Math.min(elapsedSeconds, input.question.timeLimitSeconds);
}

function validateInput(input: SubmitAnswerInput): void {
	if (input.selectedAnswer?.trim() === '') throw badRequest('selectedAnswer is required');
	if (!Number.isFinite(input.timeSpentSeconds) || input.timeSpentSeconds < 0) {
		throw badRequest('timeSpentSeconds must be zero or greater');
	}
}
