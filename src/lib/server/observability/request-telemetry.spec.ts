import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleError } from '../../../hooks.server';
import { recordApiResponse, resolveRequestId } from './request-telemetry';

const requestId = 'a34f5b6c-7d8e-4901-8abc-1234567890ab';

afterEach(() => vi.restoreAllMocks());

describe('API request telemetry', () => {
	it('preserves a valid correlation ID and replaces input that cannot be logged', () => {
		expect(resolveRequestId(requestId)).toBe(requestId);
		for (const value of [null, 'person@example.invalid', `${requestId}\n`, 'x'.repeat(1000)]) {
			const resolved = resolveRequestId(value);
			expect(resolved).toHaveLength(36);
			expect(resolved).not.toBe(value);
		}
	});

	it('logs bounded route, method, status, duration and correlation fields', () => {
		const sink = vi.spyOn(console, 'log').mockImplementation(() => {});
		recordApiResponse({
			routeId: '/api/share/[publicId]',
			requestId,
			method: 'private-method',
			status: 404,
			durationMs: 16.2
		});
		expect(sink).toHaveBeenCalledOnce();
		expect(JSON.parse(sink.mock.calls[0][0])).toEqual({
			timestamp: expect.any(String),
			level: 'info',
			message: 'api.request',
			requestId,
			path: '/api/share/[publicId]',
			method: 'OTHER',
			status: 404,
			durationMs: 16
		});
	});

	it('records server errors without exception details and skips non-API routes', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		const response = { requestId, method: 'GET', status: 503, durationMs: 8 };
		recordApiResponse({ ...response, routeId: null });
		recordApiResponse({ ...response, routeId: '/dashboard' });
		recordApiResponse({ ...response, routeId: '/api/health' });
		expect(info).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledOnce();
		expect(JSON.parse(error.mock.calls[0][0])).toEqual({
			timestamp: expect.any(String),
			level: 'error',
			message: 'api.request',
			requestId,
			path: '/api/health',
			method: 'GET',
			status: 503,
			durationMs: 8
		});
	});

	it('correlates an unhandled API failure with its route, class and driver code', async () => {
		const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cause = Object.assign(new Error('postgresql://secret@example.invalid'), {
			code: '57P01'
		});
		const error = new TypeError('private exception message', { cause });
		const path = '/api/challenge/active';

		const result = await handleError({
			error,
			event: { route: { id: path }, locals: { requestId } },
			status: 500,
			message: 'Internal Error'
		} as Parameters<typeof handleError>[0]);

		expect(result).toEqual({ message: 'Internal Error' });
		expect(sink).toHaveBeenCalledOnce();
		expect(JSON.parse(sink.mock.calls[0][0])).toEqual({
			timestamp: expect.any(String),
			level: 'error',
			message: 'api.unhandled',
			requestId,
			path,
			context: { errorName: 'TypeError', code: '57P01' }
		});
	});

	it('discards an unknown error class and a custom diagnostic code', async () => {
		const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
		class PrivateException extends Error {}
		const error = Object.assign(new PrivateException('private exception message'), {
			name: 'private@example.invalid',
			code: 'private-connection-details'
		});

		await handleError({
			error,
			event: { route: { id: '/api/challenge/active' }, locals: { requestId } },
			status: 500,
			message: 'Internal Error'
		} as Parameters<typeof handleError>[0]);

		expect(sink).toHaveBeenCalledOnce();
		expect(JSON.parse(sink.mock.calls[0][0]).context).toEqual({ errorName: 'Error' });
		expect(sink.mock.calls[0][0]).not.toMatch(/private|stack/);
	});
});
