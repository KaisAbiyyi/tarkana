import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm/errors';

const mockExecute = vi.fn();
vi.mock('$lib/server/db', () => ({
	getDb: vi.fn(() => ({
		execute: mockExecute
	}))
}));

import { GET } from './+server';

const requestId = '03b372ce-33b2-4eb5-870d-0c693f44915c';
const event = { locals: { requestId } } as Parameters<typeof GET>[0];

describe('Health Check API Endpoint', () => {
	beforeEach(() => {
		mockExecute.mockReset();
	});
	afterEach(() => vi.restoreAllMocks());

	it('returns 200 OK and healthy status when database is reachable', async () => {
		mockExecute.mockResolvedValueOnce([{ '?column?': 1 }]);

		const response = await GET(event);
		expect(response.status).toBe(200);

		const data = await response.json();
		expect(data.status).toBe('ok');
		expect(data.database).toBe('reachable');
		expect(data.version).toBe('0.1.0-beta.2');
		expect(data.timestamp).toBeDefined();
		expect(data).not.toHaveProperty('uptime');
	}, 10000);

	it('returns 503 and logs only correlated driver metadata when the database ping fails', async () => {
		const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cause = Object.assign(new Error('postgresql://secret@example.invalid'), {
			code: 'ECONNREFUSED'
		});
		mockExecute.mockRejectedValueOnce(new DrizzleQueryError('SELECT private', ['secret'], cause));

		const response = await GET(event);
		expect(response.status).toBe(503);

		const data = await response.json();
		expect(data.status).toBe('error');
		expect(data.database).toBe('unreachable');
		expect(data.version).toBe('0.1.0-beta.2');
		expect(data).not.toHaveProperty('uptime');
		expect(data).not.toHaveProperty('error');
		expect(sink).toHaveBeenCalledOnce();
		expect(JSON.parse(sink.mock.calls[0][0])).toEqual({
			timestamp: expect.any(String),
			level: 'error',
			message: 'api.health.database',
			requestId,
			path: '/api/health',
			context: { errorName: 'DrizzleQueryError', code: 'ECONNREFUSED' }
		});
	}, 10000);
});
