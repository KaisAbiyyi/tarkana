import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '$lib/server/errors';
import * as submitServiceModule from '$lib/server/sessions/submit-answer-service';
import { POST } from './+server';

vi.mock('$lib/server/security/rate-limit', () => ({
	enforceRateLimit: vi.fn().mockResolvedValue(undefined)
}));

const BODY = {
	sessionId: '11111111-1111-4111-8111-111111111111',
	sessionQuestionId: '22222222-2222-4222-8222-222222222222',
	timeSpentSeconds: 20
};

function post(body: unknown) {
	return POST({
		getClientAddress: () => '127.0.0.1',
		locals: { getUser: async () => null, locale: 'en' },
		request: { json: async () => body }
	} as never);
}

describe('POST /api/challenge/submit', () => {
	const submit = vi.fn();

	beforeEach(() => {
		vi.restoreAllMocks();
		submit.mockReset().mockResolvedValue({});
		vi.spyOn(submitServiceModule, 'createSubmitAnswerService').mockReturnValue({ submit });
	});

	it.each([null, '4'])('passes selectedAnswer %j to the service', async (selectedAnswer) => {
		const response = await post({ ...BODY, selectedAnswer });

		expect(response.status).toBe(200);
		expect(submit).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ selectedAnswer })
		);
	});

	it.each([{}, { selectedAnswer: '' }, { selectedAnswer: '  ' }, { selectedAnswer: 4 }])(
		'rejects a missing or malformed selectedAnswer in %j',
		async (answer) => {
			const response = await post({ ...BODY, ...answer });

			expect(response.status).toBe(400);
			expect(submit).not.toHaveBeenCalled();
		}
	);

	it('reports an early no-answer submission with its own error code', async () => {
		submit.mockRejectedValue(new AppError(409, 'time_not_elapsed', 'Time limit has not elapsed'));

		const response = await post({ ...BODY, selectedAnswer: null });

		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toMatchObject({
			ok: false,
			error: { code: 'time_not_elapsed' }
		});
	});
});
