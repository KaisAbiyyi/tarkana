import type { SessionAnswer, SessionQuestion } from '$lib/server/db/schema';
import type {
	ActiveQuestionDto,
	ActiveQuestionMetadata,
	ResultQuestionReviewDto
} from '$lib/server/challenge/types';

/**
 * Client fields for an unanswered question, built from known keys only so that
 * anything added to stored metadata stays server-side by default.
 */
export function toActiveQuestionMetadata(
	questionType: SessionQuestion['questionType'],
	metadata: Record<string, unknown>
): ActiveQuestionMetadata {
	const result: ActiveQuestionMetadata = {};
	if (questionType !== 'memory_pattern') return result;

	const { memorize, revealSeconds } = metadata;
	if (Array.isArray(memorize) && memorize.every((item) => typeof item === 'string')) {
		result.memorize = [...memorize];
	}
	if (typeof revealSeconds === 'number' && Number.isFinite(revealSeconds)) {
		result.revealSeconds = revealSeconds;
	}
	return result;
}

export function toActiveQuestionDto(question: SessionQuestion): ActiveQuestionDto {
	return {
		sessionQuestionId: question.id,
		categoryId: question.categoryId,
		questionType: question.questionType,
		prompt: question.prompt,
		choices: question.choices,
		difficultyScore: question.difficultyScore,
		timeLimitSeconds: question.timeLimitSeconds,
		metadata: toActiveQuestionMetadata(question.questionType, question.metadata),
		orderIndex: question.orderIndex
	};
}

/**
 * Stored in `selected_answer` when time ran out with nothing selected. Client input
 * can never produce it, because a blank answer is rejected.
 */
export const NO_ANSWER = '';

export function toResultQuestionReviewDto(input: {
	question: SessionQuestion;
	answer: SessionAnswer | null;
}): ResultQuestionReviewDto {
	return {
		sessionQuestionId: input.question.id,
		categoryId: input.question.categoryId,
		questionType: input.question.questionType,
		prompt: input.question.prompt,
		choices: input.question.choices,
		correctAnswer: input.question.correctAnswer,
		explanation: input.question.explanation,
		difficultyScore: input.question.difficultyScore,
		timeLimitSeconds: input.question.timeLimitSeconds,
		orderIndex: input.question.orderIndex,
		selectedAnswer: input.answer?.selectedAnswer || null,
		isCorrect: input.answer?.isCorrect ?? false,
		timeSpentSeconds: input.answer?.timeSpentSeconds ?? 0,
		scoreEarned: input.answer?.scoreEarned ?? 0
	};
}
