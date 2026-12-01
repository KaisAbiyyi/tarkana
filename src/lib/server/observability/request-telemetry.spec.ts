import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
