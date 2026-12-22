import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeEvent } from '$lib/server/test/fakes';

const track = vi.fn();

vi.mock('$lib/server/analytics/analytics-service', () => ({
	getAnalyticsService: () => ({ track })
}));
vi.mock('$lib/server/security/rate-limit', () => ({ enforceRateLimit: vi.fn() }));

const { POST } = await import('./+server');

function post(body: unknown) {
	const event = createFakeEvent(null);
	event.request = new Request('http://localhost:5173/api/analytics/event', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return POST(event as unknown as Parameters<typeof POST>[0]);
}

describe('POST /api/analytics/event', () => {
	beforeEach(() => {
		track.mockReset();
		track.mockResolvedValue({ id: 'evt-1' });
	});

	it('rejects the server-only daily_streak_updated event without tracking it', async () => {
		const response = await post({
			event: 'daily_streak_updated',
			properties: { outcome: 'extended', streak_length: 100 }
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ ok: false, error: { code: 'bad_request' } });
		expect(track).not.toHaveBeenCalled();
	});

	// The endpoint has no batch format: an array must not smuggle the event through.
	it('rejects an array body containing daily_streak_updated without tracking it', async () => {
		const response = await post([{ event: 'landing_view' }, { event: 'daily_streak_updated' }]);

		expect(response.status).toBe(400);
		expect(track).not.toHaveBeenCalled();
	});

	it('still accepts an ordinary canonical event', async () => {
		const response = await post({ event: 'landing_view', properties: { locale: 'id' } });

		expect(response.status).toBe(200);
		expect(track).toHaveBeenCalledTimes(1);
		expect(track).toHaveBeenCalledWith(
			expect.objectContaining({ event: 'landing_view', properties: { locale: 'id' } })
		);
	});
});
