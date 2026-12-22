import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyRepository } from '$lib/server/db/repositories/daily-repository';
import {
	createFakeEvent,
	createFakeUser,
	createProfile,
	createProfileRepositoryFake
} from '$lib/server/test/fakes';
import {
	createChallengeSession,
	createSessionAnswer,
	createSessionQuestion,
	createSessionRepositoryFake
} from './test-fakes';

const track = vi.fn();

vi.mock('$lib/server/analytics/analytics-service', () => ({
	getAnalyticsService: () => ({ track })
}));

const { createFinishChallengeService } = await import('./finish-challenge-service');

// The finish service compares against the real UTC day.
const today = new Date().toISOString().slice(0, 10);
const guestToken = 'guest-token-123456789012345678901234567890123456789012345678901234567890';

type Player = 'user' | 'guest';

function setup(player: Player, challengeType: 'daily' | 'quick' = 'daily') {
	const profile = player === 'user' ? createProfile() : null;
	const userId = profile?.id ?? null;
	const session = createChallengeSession({
		userId,
		guestToken: profile ? null : guestToken,
		challengeType,
		totalQuestions: 1
	});
	const question = createSessionQuestion({ sessionId: session.id });
	const sessionRepository = createSessionRepositoryFake({
		session,
		questions: [question],
		answers: [createSessionAnswer({ sessionQuestionId: question.id, userId })]
	});

	let status = 'in_progress';
	const dailyRepository = {
		findAttemptBySessionId: vi.fn(async () => ({
			id: 'attempt-1',
			sessionId: session.id,
			dailyChallengeId: 'daily-1',
			userId,
			guestTokenHash: profile ? null : 'guest-hash',
			isOfficial: true,
			completedAt: new Date(),
			status
		})),
		completeAttempt: vi.fn(async () => {
			status = 'completed';
		}),
		findDailyChallengeById: vi.fn(async () => ({ id: 'daily-1', challengeDate: today })),
		// Always lists today, so only the finish service can suppress the event.
		listCompletedDailyDates: vi.fn(async () => [today])
	} as unknown as DailyRepository;

	const service = createFinishChallengeService(
		sessionRepository,
		createProfileRepositoryFake(profile),
		dailyRepository
	);

	const finish = async (tabSwitchCount?: number) => {
		const event = profile
			? createFakeEvent(createFakeUser({ id: profile.id }))
			: createFakeEvent(null, { tarkana_guest_token: guestToken });
		const result = await service.finish(event, { sessionId: session.id, tabSwitchCount });
		// The streak event is not awaited by the service; let it settle.
		await new Promise((resolve) => setTimeout(resolve, 0));
		return result;
	};

	return { userId, finish };
}

function eventsNamed(name: string) {
	return track.mock.calls.map(([input]) => input).filter((input) => input.event === name);
}

describe.each<Player>(['user', 'guest'])('daily_streak_updated on finish (%s)', (player) => {
	beforeEach(() => {
		track.mockReset();
		track.mockResolvedValue({ id: 'evt' });
	});

	it('is emitted exactly once for a freshly completed daily', async () => {
		const { userId, finish } = setup(player);

		await finish();

		expect(eventsNamed('daily_streak_updated')).toEqual([
			expect.objectContaining({
				userId,
				properties: expect.objectContaining({ is_guest: player === 'guest', streak_length: 1 })
			})
		]);
	});

	it('is not emitted again when a completed session is finished twice', async () => {
		const { finish } = setup(player);

		await finish();
		await finish();

		expect(eventsNamed('daily_streak_updated')).toHaveLength(1);
	});

	it('is not emitted for a suspicious session', async () => {
		const { finish } = setup(player);

		const result = await finish(6);

		expect(result.isSuspicious).toBe(true);
		expect(eventsNamed('challenge_completed')).toHaveLength(1);
		expect(eventsNamed('daily_streak_updated')).toHaveLength(0);
	});

	it('is not emitted for a non-daily session', async () => {
		const { finish } = setup(player, 'quick');

		await finish();

		expect(eventsNamed('challenge_completed')).toHaveLength(1);
		expect(eventsNamed('daily_streak_updated')).toHaveLength(0);
	});
});

describe.each<Player>(['user', 'guest'])('dailyStreak on the finish result (%s)', (player) => {
	beforeEach(() => {
		track.mockReset();
		track.mockResolvedValue({ id: 'evt' });
	});

	it('is returned for a fresh daily and is identical when the result is reloaded', async () => {
		const { finish } = setup(player);

		const first = await finish();
		const reloaded = await finish();

		expect(first.dailyStreak).toMatchObject({ outcome: 'started', streakLength: 1 });
		expect(reloaded.dailyStreak).toEqual(first.dailyStreak);
	});

	it('is absent for a suspicious daily, including on reload', async () => {
		const { finish } = setup(player);

		expect((await finish(6)).dailyStreak).toBeUndefined();
		expect((await finish()).dailyStreak).toBeUndefined();
	});

	it('is absent for a non-daily session', async () => {
		const { finish } = setup(player, 'quick');

		expect((await finish()).dailyStreak).toBeUndefined();
	});
});
