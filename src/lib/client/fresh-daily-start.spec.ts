import { beforeEach, describe, expect, it } from 'vitest';
import {
	clearFreshDailyStart,
	markFreshDailyStart,
	takeFreshDailyStart
} from './fresh-daily-start';

const fresh = { sessionId: 'session-a', currentQuestion: { orderIndex: 0 } };

describe('fresh daily start hint', () => {
	beforeEach(clearFreshDailyStart);

	it('matches the session that was just started', () => {
		markFreshDailyStart('session-a');
		expect(takeFreshDailyStart(fresh)).toBe(true);
	});

	it('is consumed by the first read', () => {
		markFreshDailyStart('session-a');
		takeFreshDailyStart(fresh);
		expect(takeFreshDailyStart(fresh)).toBe(false);
	});

	it('is false without a hint', () => {
		expect(takeFreshDailyStart(fresh)).toBe(false);
	});

	it('is false for another session, and does not survive the mismatch', () => {
		markFreshDailyStart('session-b');
		expect(takeFreshDailyStart(fresh)).toBe(false);
		expect(takeFreshDailyStart({ ...fresh, sessionId: 'session-b' })).toBe(false);
	});

	it('is false once the session has answers', () => {
		markFreshDailyStart('session-a');
		expect(takeFreshDailyStart({ ...fresh, currentQuestion: { orderIndex: 1 } })).toBe(false);
	});

	it('is false when there is no active question', () => {
		markFreshDailyStart('session-a');
		expect(takeFreshDailyStart({})).toBe(false);
	});

	it('can be cleared before anything reads it', () => {
		markFreshDailyStart('session-a');
		clearFreshDailyStart();
		expect(takeFreshDailyStart(fresh)).toBe(false);
	});
});
