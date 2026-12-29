import { describe, expect, it } from 'vitest';
import {
	appliedRatingChange,
	formatPercent,
	formatSeconds,
	formatSignedNumber,
	labelQuestionType
} from './format';

describe('presentation format helpers', () => {
	it('formats percentage values as rounded whole percents or with one decimal', () => {
		expect(formatPercent(87.6)).toBe('87.6%');
	});

	it('formats short and long durations readably', () => {
		expect(formatSeconds(12.2)).toBe('12s');
		expect(formatSeconds(125)).toBe('2m 5s');
	});

	it('formats positive rating changes with a sign', () => {
		expect(formatSignedNumber(25)).toBe('+25');
		expect(formatSignedNumber(-10)).toBe('-10');
	});

	it('reports the rating change that happened, not the one a floor at zero swallowed', () => {
		const change = (ratingBefore: number, ratingAfter: number, ratingDelta: number) =>
			formatSignedNumber(appliedRatingChange({ ratingBefore, ratingAfter, ratingDelta }));

		expect(change(0, 0, -10)).toBe(formatSignedNumber(0));
		expect(change(4, 0, -10)).toBe('-4');
		expect(change(50, 40, -10)).toBe('-10');
		expect(change(0, 40, 40)).toBe('+40');
		expect(change(0, 0, 0)).toBe(formatSignedNumber(0));
	});

	it('labels known question types with product copy', () => {
		expect(labelQuestionType('memory_pattern')).toBe('Pattern Memory');
	});
});
