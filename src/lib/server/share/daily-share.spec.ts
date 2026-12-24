import { describe, expect, it } from 'vitest';
import { createTranslator, LOCALES } from '$lib/i18n';
import { DAILY_NUMBER_EPOCH } from '$lib/shared/constants/daily-share';
import { buildDailyShareText, dailyNumber, dailyPercentile, dailyShareTiles } from './daily-share';

const question = (id: string, orderIndex: number, timeLimitSeconds = 20) => ({
	id,
	orderIndex,
	timeLimitSeconds
});
const answer = (sessionQuestionId: string, isCorrect: boolean, timeSpentSeconds: number) => ({
	sessionQuestionId,
	isCorrect,
	timeSpentSeconds
});

describe('dailyShareTiles', () => {
	it('is fast up to and including half the limit, slow one second later', () => {
		expect(
			dailyShareTiles(
				[question('a', 0), question('b', 1), question('c', 2, 25), question('d', 3, 25)],
				[answer('a', true, 10), answer('b', true, 11), answer('c', true, 12), answer('d', true, 13)]
			)
		).toEqual(['fast', 'slow', 'fast', 'slow']);
	});

	it('marks wrong, timed-out and unanswered questions as missed, however quick', () => {
		expect(
			dailyShareTiles(
				[question('wrong', 0), question('timeout', 1), question('unanswered', 2)],
				[answer('wrong', false, 1), answer('timeout', false, 20)]
			)
		).toEqual(['miss', 'miss', 'miss']);
	});

	it('follows question order, not row order', () => {
		expect(
			dailyShareTiles([question('second', 1), question('first', 0)], [answer('first', true, 1)])
		).toEqual(['fast', 'miss']);
	});
});

describe('dailyPercentile', () => {
	it('rounds up and stays within 1..100', () => {
		expect(dailyPercentile(1, 2)).toBe(50);
		expect(dailyPercentile(1, 3)).toBe(34);
		expect(dailyPercentile(1, 100000)).toBe(1);
		expect(dailyPercentile(7, 7)).toBe(100);
		expect(dailyPercentile(9, 8)).toBe(100);
	});

	it('is omitted for an unranked player or a board of one', () => {
		expect(dailyPercentile(null, 50)).toBeNull();
		expect(dailyPercentile(1, 1)).toBeNull();
		expect(dailyPercentile(1, 0)).toBeNull();
	});
});

describe('dailyNumber', () => {
	it('counts UTC days from the epoch, starting at 1', () => {
		expect(dailyNumber(DAILY_NUMBER_EPOCH)).toBe(1);
		expect(dailyNumber('2026-10-01')).toBe(10);
		expect(dailyNumber('2027-09-22')).toBe(366);
	});
});

describe('buildDailyShareText', () => {
	const tiles = [
		...(['fast', 'fast', 'slow', 'miss', 'fast'] as const),
		...(['slow', 'fast', 'miss', 'fast', 'fast'] as const)
	];
	const input = { number: 94, tiles, streak: 5, percentile: 12, shareUrl: 'https://x/share/shr_a' };

	it('builds the headline, two rows of five, the percentile and the link', () => {
		expect(buildDailyShareText(createTranslator('id'), input)).toBe(
			'Tarkana Daily #94 · 8/10 · 🔥5\n🟩🟩🟨⬛🟩\n🟨🟩⬛🟩🟩\nTop 12% hari ini\nhttps://x/share/shr_a'
		);
		expect(buildDailyShareText(createTranslator('en'), input)).toContain('Top 12% so far today');
	});

	it('omits the flame without a streak and the line without a percentile', () => {
		const text = buildDailyShareText(createTranslator('en'), {
			...input,
			streak: 0,
			percentile: null
		});
		expect(text).toBe('Tarkana Daily #94 · 8/10\n🟩🟩🟨⬛🟩\n🟨🟩⬛🟩🟩\nhttps://x/share/shr_a');
	});

	it('fills every placeholder in every language', () => {
		for (const locale of LOCALES) {
			const text = buildDailyShareText(createTranslator(locale), input);
			expect(text, locale).toContain('#94');
			expect(text, locale).toContain('12');
			expect(text, locale).not.toMatch(/[{}]/);
		}
	});
});
