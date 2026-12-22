import { describe, expect, it } from 'vitest';
import { QUESTION_TYPES, type QuestionType } from '$lib/shared/constants/challenge';
import type { SessionAnswer, SessionQuestion } from '$lib/server/db/schema';
import { NO_ANSWER, toActiveQuestionDto, toResultQuestionReviewDto } from './dto';
import {
	toActiveQuestionDto as toEdgeActiveQuestionDto,
	toResultQuestionReviewDto as toEdgeResultQuestionReviewDto
} from '../../../../supabase/functions/_shared/server/sessions/dto';

const ACTIVE_KEYS = [
	'categoryId',
	'choices',
	'difficultyScore',
	'metadata',
	'orderIndex',
	'prompt',
	'questionType',
	'sessionQuestionId',
	'timeLimitSeconds'
];

const REVIEW_KEYS = [
	'categoryId',
	'choices',
	'correctAnswer',
	'difficultyScore',
	'explanation',
	'isCorrect',
	'orderIndex',
	'prompt',
	'questionType',
	'scoreEarned',
	'selectedAnswer',
	'sessionQuestionId',
	'timeLimitSeconds',
	'timeSpentSeconds'
];

function question(
	questionType: QuestionType,
	metadata: Record<string, unknown> = {}
): SessionQuestion {
	return {
		id: 'question-id',
		sessionId: 'session-id',
		categoryId: 'category-id',
		questionType,
		prompt: 'prompt',
		choices: ['a', 'b'],
		correctAnswer: 'a',
		explanation: 'explanation',
		difficultyScore: 100,
		timeLimitSeconds: 30,
		generatedSeed: 'seed',
		createdAt: new Date(0),
		orderIndex: 0,
		metadata: {
			memorize: ['circle', 'star'],
			revealSeconds: 3,
			ruleType: 'rule',
			sequence: ['a'],
			pattern: ['a'],
			someFutureKey: 'value',
			...metadata
		}
	} as SessionQuestion;
}

describe.each([
	['web', toActiveQuestionDto, toResultQuestionReviewDto],
	['edge function', toEdgeActiveQuestionDto, toEdgeResultQuestionReviewDto]
])('%s question payloads', (_name, toActive, toReview) => {
	it.each(QUESTION_TYPES)('returns only the allowed active fields for %s', (questionType) => {
		const dto = toActive(question(questionType));

		expect(Object.keys(dto).sort()).toEqual(ACTIVE_KEYS);
		expect(dto.metadata).toStrictEqual(
			questionType === 'memory_pattern' ? { memorize: ['circle', 'star'], revealSeconds: 3 } : {}
		);
	});

	it('omits memory fields that are missing or have an unexpected type', () => {
		const metadata = { memorize: [{ nested: 'value' }], revealSeconds: '3' };

		expect(toActive(question('memory_pattern', metadata)).metadata).toStrictEqual({});
		expect(
			toActive({ ...question('memory_pattern'), metadata: {} } as SessionQuestion).metadata
		).toStrictEqual({});
	});

	it.each(QUESTION_TYPES)('returns only the review fields for %s', (questionType) => {
		const dto = toReview({ question: question(questionType), answer: null });

		expect(Object.keys(dto).sort()).toEqual(REVIEW_KEYS);
	});
});

describe('unanswered question review', () => {
	it('reports a stored no-answer as null', () => {
		const dto = toResultQuestionReviewDto({
			question: question('number_sequence'),
			answer: { selectedAnswer: NO_ANSWER, isCorrect: false } as SessionAnswer
		});

		expect(dto.selectedAnswer).toBeNull();
	});
});
