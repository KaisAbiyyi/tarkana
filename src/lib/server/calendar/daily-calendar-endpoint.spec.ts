import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../../routes/api/challenge/daily/calendar/+server';
import { AppError } from '$lib/server/errors';

const mocks = vi.hoisted(() => ({
	listCompletedDailyResults: vi.fn(),
	enforceRateLimit: vi.fn(),
	getOptionalProfile: vi.fn()
}));

vi.mock('$lib/server/db/repositories/daily-repository', () => ({
	createDailyRepository: () => ({ listCompletedDailyResults: mocks.listCompletedDailyResults })
}));
vi.mock('$lib/server/security/rate-limit', () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock('$lib/server/auth/guards', () => ({ getOptionalProfile: mocks.getOptionalProfile }));

async function call(query = '', options: { userId?: string; guestToken?: string } = {}) {
	mocks.getOptionalProfile.mockResolvedValue(options.userId ? { id: options.userId } : null);
	const setHeaders = vi.fn();
	const response = await GET({
		url: new URL(`http://localhost/api/challenge/daily/calendar${query}`),
		locals: {
			locale: 'en',
			getUser: async () => (options.userId ? { id: options.userId } : null)
		},
		cookies: { get: () => options.guestToken },
		getClientAddress: () => '203.0.113.9',
		setHeaders
	} as unknown as Parameters<typeof GET>[0]);
	return { response, body: await response.json(), setHeaders };
}

describe('GET /api/challenge/daily/calendar', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.listCompletedDailyResults.mockResolvedValue([]);
	});

	it('scopes to the signed-in user, ignoring client-supplied identity and guest cookie', async () => {
		const today = new Date().toISOString().slice(0, 10);
		mocks.listCompletedDailyResults.mockResolvedValue([{ challengeDate: today, accuracy: 80 }]);

		const { response, body, setHeaders } = await call('?userId=someone-else', {
			userId: 'user-1',
			guestToken: 'guest'
		});

		expect(response.status).toBe(200);
		expect(mocks.listCompletedDailyResults).toHaveBeenCalledWith({ userId: 'user-1' });
		expect(body.data.days).toEqual([{ date: today, status: 'completed', accuracy: 80 }]);
		expect(Object.keys(body.data).sort()).toEqual([
			'days',
			'firstMonth',
			'hasHistory',
			'month',
			'today'
		]);
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'private, no-store' });
		expect(mocks.enforceRateLimit).toHaveBeenCalledWith('user:user-1:daily-calendar', {
			maxRequests: 60,
			windowMs: 60_000
		});
	});

	it('scopes a guest to the hashed guest cookie', async () => {
		await call('', { guestToken: 'raw-token' });
		expect(mocks.listCompletedDailyResults).toHaveBeenCalledWith({
			guestTokenHash: expect.stringMatching(/^[0-9a-f]{64}$/)
		});
		expect(mocks.enforceRateLimit).toHaveBeenCalledWith(
			'ip:203.0.113.9:daily-calendar',
			expect.anything()
		);
	});

	it('returns an empty month without any identity', async () => {
		const { body } = await call();
		expect(body.data).toMatchObject({ hasHistory: false, days: [] });
		expect(mocks.listCompletedDailyResults).not.toHaveBeenCalled();
	});

	it.each(['?month=2026-13', '?month=', '?month=9999-01', '?month=nope'])(
		'answers 400 for %s',
		async (query) => {
			const { response, body } = await call(query, { guestToken: 'raw-token' });
			expect(response.status).toBe(400);
			expect(body.ok).toBe(false);
			expect(mocks.listCompletedDailyResults).not.toHaveBeenCalled();
		}
	);

	it('answers 429 when rate limited', async () => {
		mocks.enforceRateLimit.mockRejectedValueOnce(new AppError(429, 'bad_request', 'slow down'));
		const { response } = await call();
		expect(response.status).toBe(429);
	});

	it('does not leak internal errors', async () => {
		mocks.listCompletedDailyResults.mockRejectedValue(new Error('secret connection string'));
		const { response, body } = await call('', { guestToken: 'raw-token' });
		expect(response.status).toBe(500);
		expect(JSON.stringify(body)).not.toContain('secret');
	});
});
