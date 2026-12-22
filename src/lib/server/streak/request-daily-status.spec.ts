import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import type { DailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { loadDailyStatus } from './request-daily-status';

const event = () => ({ locals: { requestId: 'req-1' } }) as unknown as RequestEvent;

function serviceReturning(getStatus: DailyChallengeService['getStatus']) {
	const spy = vi.fn(getStatus);
	return { spy, create: () => ({ getStatus: spy }) as unknown as DailyChallengeService };
}

describe('loadDailyStatus', () => {
	it('queries once per request, however many loads ask', async () => {
		const { spy, create } = serviceReturning(async () => ({ date: '2026-12-22' }) as never);
		const request = event();

		const [header, card] = await Promise.all([
			loadDailyStatus(request, create),
			// SvelteKit hands each load its own event object sharing `locals`.
			loadDailyStatus({ ...request }, create)
		]);

		expect(header).toBe(card);
		expect(spy).toHaveBeenCalledTimes(1);

		await loadDailyStatus(event(), create);
		expect(spy).toHaveBeenCalledTimes(2);
	});

	it('resolves to null and logs when the status cannot be loaded', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { create } = serviceReturning(async () => {
			throw new Error('db down');
		});

		await expect(loadDailyStatus(event(), create)).resolves.toBeNull();
		expect(log).toHaveBeenCalledWith(expect.stringContaining('daily_status.load_failed'));
		log.mockRestore();
	});
});
