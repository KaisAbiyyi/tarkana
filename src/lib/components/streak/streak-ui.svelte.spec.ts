import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { DailyStreakDto, DailyStreakResultDto } from '$lib/shared/types/streak';
import DailyChallengeCard from './DailyChallengeCard.svelte';
import DailyStreakCelebration from './DailyStreakCelebration.svelte';
import StreakIndicator from './StreakIndicator.svelte';

const streak = (overrides: Partial<DailyStreakDto> = {}): DailyStreakDto => ({
	currentStreak: 4,
	longestStreak: 9,
	freezesAvailable: 0,
	freezesPendingUse: 0,
	completedToday: false,
	lastCompletedDate: '2026-12-21',
	state: 'at_risk',
	nextMilestone: 7,
	rulesVersion: 1,
	...overrides
});

const result = (overrides: Partial<DailyStreakResultDto> = {}): DailyStreakResultDto => ({
	outcome: 'extended',
	streakLength: 4,
	previousStreak: 3,
	freezesUsed: 0,
	freezeEarned: false,
	freezesAvailable: 0,
	maxFreezes: 2,
	milestoneReached: null,
	nextMilestone: 7,
	...overrides
});

describe('streak header indicator', () => {
	it('is muted with an accessible label when today is not counted', async () => {
		render(StreakIndicator, { streak: streak() });

		const link = page.getByRole('link', { name: 'Daily streak: 4. Today is not counted.' });
		await expect.element(link).toHaveAttribute('data-active', 'false');
		await expect.element(link).toHaveAttribute('href', '/daily');
	});

	it('is active once today is counted', async () => {
		render(StreakIndicator, { streak: streak({ completedToday: true, state: 'safe' }) });

		await expect
			.element(page.getByRole('link', { name: 'Daily streak: 4. Today is counted.' }))
			.toHaveAttribute('data-active', 'true');
	});

	it.each([undefined, null])('renders no link while loading or failed (%s)', async (value) => {
		const { container } = render(StreakIndicator, { streak: value });
		expect(container.querySelector('a')).toBeNull();
	});
});

describe('daily challenge card', () => {
	const card = (
		attemptStatus: 'not_started' | 'in_progress' | 'completed' | 'abandoned',
		overrides: Partial<DailyStreakDto> = {},
		secondsUntilReset = 3661
	) =>
		render(DailyChallengeCard, {
			status: { attemptStatus, secondsUntilReset, streak: streak(overrides) }
		});

	it('invites an unplayed player and explains the risk', async () => {
		card('not_started');

		await expect
			.element(page.getByRole('link', { name: 'Play daily' }))
			.toHaveAttribute('href', '/daily');
		await expect
			.element(page.getByText('Complete today’s daily to extend your streak.'))
			.toBeInTheDocument();
	});

	it.each([
		['broken', 'Your last streak ended. Play today to start a new one.'],
		['none', 'Complete today’s daily to start a streak.']
	] as const)('explains a %s streak', async (state, message) => {
		card('not_started', { state, currentStreak: 0 });
		await expect.element(page.getByText(message)).toBeInTheDocument();
	});

	it('mentions freezes covering missed days', async () => {
		card('not_started', { freezesPendingUse: 2 });
		await expect.element(page.getByText(/covering missed days: 2/)).toBeInTheDocument();
	});

	it('offers to resume an in-progress daily', async () => {
		card('in_progress');
		await expect
			.element(page.getByRole('link', { name: 'Resume daily' }))
			.toHaveAttribute('href', '/challenge');
	});

	it('shows the UTC reset countdown when completed', async () => {
		card('completed', { completedToday: true, state: 'safe' });

		await expect.element(page.getByTestId('daily-countdown')).toHaveTextContent(/01:0[01]:\d\d/);
		await expect.element(page.getByRole('link')).not.toBeInTheDocument();
	});

	it('never invites a replay after a completion that was not counted', async () => {
		card('completed', { completedToday: false });

		await expect
			.element(page.getByText('This attempt did not count toward your streak.'))
			.toBeInTheDocument();
		await expect.element(page.getByRole('link')).not.toBeInTheDocument();
		await expect.element(page.getByText(/extend your streak/)).not.toBeInTheDocument();
	});

	it('does not invite a replay after a forfeit', async () => {
		card('abandoned');
		await expect.element(page.getByText('Today’s attempt was forfeited')).toBeInTheDocument();
		await expect.element(page.getByRole('link')).not.toBeInTheDocument();
	});

	it('shows a loading state', async () => {
		render(DailyChallengeCard, { status: undefined });
		await expect.element(page.getByRole('status')).toHaveTextContent('Loading daily streak');
	});

	it('shows an error state with a working retry', async () => {
		const onRetry = vi.fn();
		render(DailyChallengeCard, { status: null, onRetry });

		await page.getByRole('button', { name: 'Try again' }).click();
		expect(onRetry).toHaveBeenCalledOnce();
	});
});

describe('daily streak celebration', () => {
	it('animates +1 for an extension and shows the next milestone', async () => {
		render(DailyStreakCelebration, { streak: result() });

		await expect.element(page.getByTestId('streak-plus-one')).toHaveTextContent('+1');
		await expect.element(page.getByText('Day 4')).toBeInTheDocument();
		await expect.element(page.getByText('Next milestone: day 7')).toBeInTheDocument();
		await expect.element(page.getByTestId('streak-milestone')).not.toBeInTheDocument();
	});

	it('calls out a milestone and an earned freeze', async () => {
		render(DailyStreakCelebration, {
			streak: result({
				streakLength: 7,
				milestoneReached: 7,
				freezeEarned: true,
				freezesAvailable: 1
			})
		});

		await expect.element(page.getByText('Milestone reached: day 7!')).toBeInTheDocument();
		await expect.element(page.getByTestId('streak-freeze-earned')).toBeInTheDocument();
		await expect.element(page.getByText('Freezes held: 1/2')).toBeInTheDocument();
	});

	it('reports used freezes', async () => {
		render(DailyStreakCelebration, { streak: result({ freezesUsed: 2 }) });
		await expect
			.element(page.getByTestId('streak-freeze-used'))
			.toHaveTextContent('Freezes used for missed days: 2');
	});

	it('does not show +1 on a restart', async () => {
		render(DailyStreakCelebration, {
			streak: result({ outcome: 'restarted', streakLength: 1 })
		});

		await expect.element(page.getByText('A new streak begins')).toBeInTheDocument();
		await expect.element(page.getByTestId('streak-plus-one')).not.toBeInTheDocument();
	});
});
