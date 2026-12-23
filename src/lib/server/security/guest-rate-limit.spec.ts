import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRateLimitStore } from '$lib/server/security/rate-limit';
import { GUEST_TOKEN_COOKIE, hashGuestToken } from '$lib/server/sessions/guest-token';
import {
	createChallengeSession,
	createSessionQuestion,
	createSessionRepositoryFake
} from '$lib/server/sessions/test-fakes';
import {
	createFakeEvent,
	createFakeUser,
	createProfile,
	createProfileRepositoryFake
} from '$lib/server/test/fakes';
import { POST as startPost } from '../../../routes/api/challenge/start/+server';
import { POST as submitPost } from '../../../routes/api/challenge/submit/+server';
import { GAME_RATE_LIMITS } from './guest-rate-limit';

// No database: the real limiter counts in memory.
vi.mock('$lib/server/db', () => ({
	getDb: () => {
		throw new Error('no database in this test');
	}
}));
vi.mock('$lib/server/observability/logger', () => ({ logger: { warn: vi.fn() } }));

const repositories = vi.hoisted(() => ({ session: null as unknown, profile: null as unknown }));
vi.mock('$lib/server/db/repositories/session-repository', () => ({
	createSessionRepository: () => repositories.session
}));
vi.mock('$lib/server/db/repositories/profile-repository', () => ({
	createProfileRepository: () => repositories.profile
}));
vi.mock('$lib/server/sessions/start-challenge-service', () => ({
	createStartChallengeService: () => ({ start: async () => ({}) })
}));

const QUESTION_ID = '22222222-2222-4222-8222-222222222222';
const PER_GUEST = GAME_RATE_LIMITS['challenge-submit'].perPlayer;
const IP_CEILING = GAME_RATE_LIMITS['challenge-submit'].guestIpCeiling;

type User = ReturnType<typeof createFakeUser> | null;

function event(user: User, guestToken: string | null, body: unknown, ip = '203.0.113.7') {
	const fake = createFakeEvent(user, guestToken ? { [GUEST_TOKEN_COOKIE]: guestToken } : undefined);
	Object.assign(fake, { getClientAddress: () => ip, request: { json: async () => body } });
	Object.assign(fake.locals, { locale: 'en' });
	return fake as never;
}

/** One in-progress session per owner; a session is only found with its own token or user id. */
function seedSessions(...owners: { guestToken?: string; userId?: string }[]) {
	const sessions = owners.map((owner, index) => {
		const id = `${index + 1}`.repeat(8) + '-1111-4111-8111-111111111111';
		return {
			owner,
			session: createChallengeSession({
				id,
				userId: owner.userId ?? null,
				guestToken: owner.guestToken ? hashGuestToken(owner.guestToken) : null
			})
		};
	});
	const base = createSessionRepositoryFake({
		session: sessions[0].session,
		questions: [createSessionQuestion({ id: QUESTION_ID })]
	});
	const find = (predicate: (item: (typeof sessions)[number]) => boolean) =>
		sessions.find(predicate)?.session ?? null;

	repositories.session = {
		...base,
		findGuestSession: async (id: string, token: string) =>
			find((s) => s.session.id === id && s.owner.guestToken === token),
		findOwnedSession: async (id: string, userId: string) =>
			find((s) => s.session.id === id && s.owner.userId === userId),
		findQuestionById: async () => null
	};
	return sessions.map((s) => s.session.id);
}

/**
 * Submits an answer. The fake repository has no such question, so a request that gets past the
 * limiter and the ownership check ends in 403.
 */
async function submit(
	guestToken: string | null,
	sessionId: string,
	{ user = null as User, ip = undefined as string | undefined } = {}
): Promise<number> {
	const body = {
		sessionId,
		sessionQuestionId: QUESTION_ID,
		selectedAnswer: '4',
		timeSpentSeconds: 1
	};
	const response = await submitPost(event(user, guestToken, body, ip));
	return response.status;
}

async function repeat(times: number, request: (index: number) => Promise<number>) {
	const statuses: number[] = [];
	for (let i = 0; i < times; i++) statuses.push(await request(i));
	return statuses;
}

beforeEach(() => {
	resetRateLimitStore();
	repositories.profile = createProfileRepositoryFake(null);
});

describe('guest rate limits on submit', () => {
	it('gives two guests on one address their own quota each', async () => {
		const [first, second] = seedSessions({ guestToken: 'alpha' }, { guestToken: 'beta' });

		expect(await repeat(PER_GUEST, () => submit('alpha', first))).not.toContain(429);
		expect(await repeat(PER_GUEST, () => submit('beta', second))).not.toContain(429);
	});

	it('still limits one guest, without affecting another', async () => {
		const [first, second] = seedSessions({ guestToken: 'alpha' }, { guestToken: 'beta' });

		const statuses = await repeat(PER_GUEST + 1, () => submit('alpha', first));

		expect(statuses.slice(0, PER_GUEST)).not.toContain(429);
		expect(statuses[PER_GUEST]).toBe(429);
		expect(await submit('beta', second)).toBe(403);
	});

	it('stops a client that changes its guest identity at the address ceiling', async () => {
		const owners = Array.from({ length: 9 }, (_, i) => ({ guestToken: `rotating-${i}` }));
		const ids = seedSessions(...owners);

		const statuses = await repeat(IP_CEILING, (i) => {
			const owner = i % owners.length;
			return submit(owners[owner].guestToken, ids[owner]);
		});

		expect(statuses.filter((status) => status === 403)).toHaveLength(
			Math.min(IP_CEILING, owners.length * PER_GUEST)
		);
		expect(await submit('rotating-new', ids[0])).toBe(429);
		expect(await submit('rotating-0', ids[0], { ip: '203.0.113.8' })).not.toBe(404);
	});

	it.each([
		['no guest cookie', null],
		['a made-up guest cookie', 'made-up']
	])('counts requests with %s against the address ceiling', async (_label, token) => {
		const [id] = seedSessions({ guestToken: 'alpha' });

		const statuses = await repeat(IP_CEILING, () => submit(token, id));

		expect(statuses).not.toContain(429);
		expect(await submit(token, id)).toBe(429);
		expect(await submit('alpha', id)).toBe(429);
	});

	it('does not spend a guest quota on requests from someone who does not own the session', async () => {
		const [first] = seedSessions({ guestToken: 'alpha' });

		await repeat(PER_GUEST + 1, () => submit('intruder', first));

		expect(await submit('alpha', first)).toBe(403);
	});

	it('keeps signed-in users on one quota per user id, apart from the address ceiling', async () => {
		const user = createFakeUser();
		const profile = createProfile({ id: user.id });
		repositories.profile = createProfileRepositoryFake(profile);
		const [own, guests] = seedSessions({ userId: user.id }, { guestToken: 'alpha' });
		await repeat(IP_CEILING + 1, () => submit(null, guests));

		const statuses = await repeat(PER_GUEST + 1, () => submit(null, own, { user }));

		expect(statuses.slice(0, PER_GUEST)).not.toContain(429);
		expect(statuses[PER_GUEST]).toBe(429);
		expect(await submit(null, own, { user, ip: '203.0.113.9' })).toBe(429);
	});
});

describe('guest rate limits on start', () => {
	const { perPlayer, guestIpCeiling } = GAME_RATE_LIMITS['challenge-start'];
	const start = async (guestToken: string | null) =>
		(await startPost(event(null, guestToken, { challengeType: 'quick' }))).status;

	it('lets 30 new guests on one address start together', async () => {
		expect(await repeat(30, () => start(null))).not.toContain(429);
		expect(await repeat(30, (i) => start(`pupil-${i}`))).not.toContain(429);
	});

	it('still limits one guest', async () => {
		const statuses = await repeat(perPlayer + 1, () => start('alpha'));

		expect(statuses.slice(0, perPlayer)).not.toContain(429);
		expect(statuses[perPlayer]).toBe(429);
		expect(await start('beta')).toBe(200);
	});

	it.each([
		['drops its cookie', () => null],
		['rotates its cookie', (i: number) => `rotating-${i}`]
	])('stops a client that %s at the address ceiling', async (_label, token) => {
		const statuses = await repeat(guestIpCeiling + 1, (i) => start(token(i)));

		expect(statuses.slice(0, guestIpCeiling)).not.toContain(429);
		expect(statuses[guestIpCeiling]).toBe(429);
	});
});
