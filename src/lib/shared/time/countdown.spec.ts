import { describe, expect, it } from 'vitest';
import { formatCountdown } from './countdown';

describe('formatCountdown', () => {
	it.each([
		[0, '00:00:00'],
		[-5, '00:00:00'],
		[61.9, '00:01:01'],
		[86_399, '23:59:59']
	])('formats %s seconds', (seconds, expected) => {
		expect(formatCountdown(seconds)).toBe(expected);
	});
});
