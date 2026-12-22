import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyRepository } from '$lib/server/db/repositories/daily-repository';

const track = vi.fn();

vi.mock('$lib/server/analytics/analytics-service', () => ({
	getAnalyticsService: () => ({ track })
}));

const { createDailyStreakService } = await import('./daily-streak-service');

function repoWithDates(dates: string[] | Error): DailyRepository {
	return {
		listCompletedDailyDates: vi.fn(async () => {
			if (dates instanceof Error) throw dates;
			return dates;
		})
	} as unknown as DailyRepository;
}

describe('daily streak service', () => {
	beforeEach(() => {
		track.mockReset();
		track.mockResolvedValue({ id: 'evt' });
	});

	it('returns an empty streak without querying when there is no identity', async () => {
		const repo = repoWithDates(['2026-11-20']);
		const streak = await createDailyStreakService(repo).getStreak(null, '2026-11-20');
		expect(streak.state).toBe('none');
		expect(repo.listCompletedDailyDates).not.toHaveBeenCalled();
	});

	it('evaluates the identity streak from repository dates', async () => {
		const repo = repoWithDates(['2026-11-18', '2026-11-19']);
		const streak = await createDailyStreakService(repo).getStreak(
			{ userId: 'user-1' },
			'2026-11-20'
		);
		expect(repo.listCompletedDailyDates).toHaveBeenCalledWith({ userId: 'user-1' });
		expect(streak).toMatchObject({ state: 'at_risk', currentStreak: 2 });
	});

	it('tracks daily_streak_updated with allowlisted properties', async () => {
		const repo = repoWithDates(['2026-11-18', '2026-11-19', '2026-11-20']);
		await createDailyStreakService(repo).trackStreakUpdate({
			identity: { guestTokenHash: 'hash' },
			completedDate: '2026-11-20',
			distinctId: 'dist-1',
			userId: null,
			isGuest: true
		});

		expect(track).toHaveBeenCalledWith({
			distinctId: 'dist-1',
			userId: null,
			event: 'daily_streak_updated',
			properties: {
				outcome: 'extended',
				streak_length: 3,
				previous_streak_length: 2,
				freezes_used: 0,
				freeze_earned: false,
				milestone_reached: 3,
				is_guest: true,
				rules_version: 1
			}
		});
	});

	it('does not track when the completion is excluded from the streak (e.g. suspicious)', async () => {
		const repo = repoWithDates(['2026-11-18']);
		await createDailyStreakService(repo).trackStreakUpdate({
			identity: { userId: 'user-1' },
			completedDate: '2026-11-20',
			distinctId: 'dist-1',
			userId: 'user-1',
			isGuest: false
		});
		expect(track).not.toHaveBeenCalled();
	});

	it('never throws when the repository or analytics fails', async () => {
		const failingRepo = repoWithDates(new Error('db down'));
		await expect(
			createDailyStreakService(failingRepo).trackStreakUpdate({
				identity: { userId: 'user-1' },
				completedDate: '2026-11-20',
				distinctId: 'dist-1',
				userId: 'user-1',
				isGuest: false
			})
		).resolves.toBeUndefined();

		track.mockRejectedValueOnce(new Error('analytics down'));
		await expect(
			createDailyStreakService(repoWithDates(['2026-11-20'])).trackStreakUpdate({
				identity: { userId: 'user-1' },
				completedDate: '2026-11-20',
				distinctId: 'dist-1',
				userId: 'user-1',
				isGuest: false
			})
		).resolves.toBeUndefined();
	});
});

describe('daily streak result feedback', () => {
	const today = '2026-12-22';

	function datesEnding(end: string, length: number): string[] {
		const last = Date.parse(`${end}T00:00:00.000Z`);
		return Array.from({ length }, (_, i) =>
			new Date(last - (length - 1 - i) * 86_400_000).toISOString().slice(0, 10)
		);
	}

	function resultRepo(options: {
		dates: string[];
		challengeDate?: string;
		attempt?: Record<string, unknown> | null;
	}) {
		const attempt =
			options.attempt === null
				? null
				: {
						dailyChallengeId: 'daily-1',
						userId: 'user-1',
						guestTokenHash: null,
						status: 'completed',
						isOfficial: true,
						completedAt: new Date(`${today}T10:00:00.000Z`),
						...options.attempt
					};
		return {
			findAttemptBySessionId: vi.fn(async () => attempt),
			findDailyChallengeById: vi.fn(async () => ({
				challengeDate: options.challengeDate ?? today
			})),
			listCompletedDailyDates: vi.fn(async () => options.dates)
		} as unknown as DailyRepository;
	}

	const resultFor = (repo: DailyRepository) =>
		createDailyStreakService(repo).getResultStreak('session-1', today);

	it('reports an extension with milestone and next milestone', async () => {
		expect(await resultFor(resultRepo({ dates: datesEnding(today, 3) }))).toEqual({
			outcome: 'extended',
			streakLength: 3,
			previousStreak: 2,
			freezesUsed: 0,
			freezeEarned: false,
			freezesAvailable: 0,
			maxFreezes: 2,
			milestoneReached: 3,
			nextMilestone: 7
		});
	});

	it('reports an earned freeze on day 7', async () => {
		expect(await resultFor(resultRepo({ dates: datesEnding(today, 7) }))).toMatchObject({
			freezeEarned: true,
			freezesAvailable: 1,
			milestoneReached: 7
		});
	});

	it('reports a freeze spent on a missed day', async () => {
		const dates = [...datesEnding('2026-12-20', 7), today];
		expect(await resultFor(resultRepo({ dates }))).toMatchObject({
			outcome: 'extended',
			streakLength: 8,
			freezesUsed: 1,
			freezesAvailable: 0,
			freezeEarned: false
		});
	});

	it('reports a restart after too many missed days', async () => {
		expect(await resultFor(resultRepo({ dates: ['2026-12-01', today] }))).toMatchObject({
			outcome: 'restarted',
			streakLength: 1,
			previousStreak: 1
		});
	});

	it('uses the guest token for an unclaimed attempt', async () => {
		const repo = resultRepo({
			dates: [today],
			attempt: { userId: null, guestTokenHash: 'hash' }
		});
		expect(await resultFor(repo)).toMatchObject({ outcome: 'started' });
		expect(repo.listCompletedDailyDates).toHaveBeenCalledWith({ guestTokenHash: 'hash' });
	});

	it('still celebrates a daily started yesterday and finished after midnight', async () => {
		const repo = resultRepo({ dates: ['2026-12-21'], challengeDate: '2026-12-21' });
		expect(await resultFor(repo)).toMatchObject({ streakLength: 1 });
	});

	it.each([
		['there is no attempt', { dates: [today], attempt: null }],
		['the attempt is unofficial', { dates: [today], attempt: { isOfficial: false } }],
		['the attempt is abandoned', { dates: [today], attempt: { status: 'abandoned' } }],
		['the date is not counted (suspicious)', { dates: ['2026-12-21'] }],
		[
			'the result is old',
			{
				dates: ['2026-12-10'],
				challengeDate: '2026-12-10',
				attempt: { completedAt: new Date('2026-12-10T10:00:00.000Z') }
			}
		],
		['a newer day is already counted', { dates: [today, '2026-12-23'] }]
	])('returns null when %s', async (_name, options) => {
		expect(await resultFor(resultRepo(options))).toBeNull();
	});

	it('returns null instead of throwing when the repository fails', async () => {
		const repo = {
			findAttemptBySessionId: vi.fn(async () => {
				throw new Error('db down');
			})
		} as unknown as DailyRepository;
		expect(await resultFor(repo)).toBeNull();
	});
});
