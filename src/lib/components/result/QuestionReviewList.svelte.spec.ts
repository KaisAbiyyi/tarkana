import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import QuestionReviewList from './QuestionReviewList.svelte';
import '../../../routes/layout.css';
import type { ResultQuestionReviewDto } from '$lib/server/challenge/types';

const item = (overrides: Partial<ResultQuestionReviewDto>): ResultQuestionReviewDto => ({
	sessionQuestionId: 'q1',
	categoryId: 'c1',
	orderIndex: 0,
	questionType: 'symbol_pattern',
	prompt:
		'Find the next symbol: triangle-right | triangle-down | triangle-left | triangle-up | triangle-right | ?',
	choices: ['triangle-down', 'triangle-up'],
	correctAnswer: 'triangle-down',
	selectedAnswer: 'triangle-up',
	explanation: 'Rotation: the shape turns one step each time.',
	difficultyScore: 100,
	timeLimitSeconds: 25,
	isCorrect: false,
	timeSpentSeconds: 4,
	scoreEarned: 0,
	...overrides
});

describe('QuestionReviewList prompts', () => {
	it('draws a symbol prompt as labelled shapes with a "?" slot', async () => {
		const { container } = render(QuestionReviewList, { review: [item({})] });

		await expect
			.element(page.getByRole('heading', { name: 'Find the next symbol' }))
			.toBeInTheDocument();
		const sequence = page.getByRole('group', {
			name: 'Triangle facing right, Triangle facing down, Triangle facing left, Triangle facing up, Triangle facing right, Unknown symbol'
		});
		await expect.element(sequence).toBeInTheDocument();
		await expect.element(sequence.getByRole('img', { name: 'Unknown symbol' })).toBeInTheDocument();
		expect(sequence.element().querySelectorAll('svg')).toHaveLength(5);
		expect(container.textContent).not.toContain('triangle-');
	});

	it('wraps the shapes instead of overflowing a 320px screen', async () => {
		await page.viewport(320, 700);
		const { container } = render(QuestionReviewList, { review: [item({})] });

		const group = container.querySelector<HTMLElement>('[role="group"]')!;
		expect(getComputedStyle(group).flexWrap).toBe('wrap');
		expect(group.scrollWidth).toBeLessThanOrEqual(group.clientWidth);
		await page.viewport(1280, 720);
	});

	it('names the shapes in an alternating-symbol explanation', async () => {
		const { container } = render(QuestionReviewList, {
			review: [item({ explanation: 'Alternating symbols: hex and triangle-left repeat in turn.' })]
		});

		await expect
			.element(
				page.getByText('Alternating symbols: Hexagon and Triangle facing left repeat in turn.')
			)
			.toBeInTheDocument();
		expect(container.textContent).not.toContain('triangle-');
	});
});
