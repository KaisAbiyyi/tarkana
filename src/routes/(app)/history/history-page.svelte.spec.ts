import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

const session = (id: string, ratingBefore: number, ratingAfter: number) => ({
	id,
	challengeType: 'quick',
	mode: 'mixed',
	status: 'completed',
	totalQuestions: 5,
	totalScore: 100,
	accuracy: 20,
	averageTimeSeconds: 3,
	ratingBefore,
	ratingAfter,
	ratingDelta: -10,
	rankBefore: 'Bronze Mind',
	rankAfter: 'Bronze Mind',
	createdAt: '2026-01-02T10:00:00.000Z',
	completedAt: '2026-01-02T10:01:00.000Z',
	validAchievements: []
});

const data = {
	filter: 'all',
	history: {
		items: [session('a', 0, 0), session('b', 4, 0), session('c', 50, 40)],
		total: 3,
		summary: {
			totalCompleted: 3,
			bestScore: 100,
			averageAccuracy: 20,
			totalRatingDelta: 0,
			averageTimeSeconds: 3
		},
		filterCounts: {}
	}
};

describe('history page', () => {
	it('shows the rating change that happened, also at zero', async () => {
		render(Page, { data: data as never });

		await expect.element(page.getByText('(-4)', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('(-10)', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('(0)', { exact: true })).toBeInTheDocument();
	});
});
