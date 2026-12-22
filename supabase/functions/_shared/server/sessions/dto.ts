import type { SessionAnswer, SessionQuestion } from '../../server/db/schema.ts';
import type { ActiveQuestionDto, ResultQuestionReviewDto } from '../../server/challenge/types.ts';
import { toActiveQuestionMetadata } from './active-question-metadata.ts';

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
		selectedAnswer: input.answer?.selectedAnswer ?? null,
		isCorrect: input.answer?.isCorrect ?? false,
		timeSpentSeconds: input.answer?.timeSpentSeconds ?? 0,
		scoreEarned: input.answer?.scoreEarned ?? 0
	};
}
