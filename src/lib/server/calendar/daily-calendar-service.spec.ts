import { describe, expect, it, vi } from 'vitest';
import { resolveDailyStreakFreezeDays } from '$lib/server/streak/daily-streak';
import { buildMonthGrid, shiftMonth } from '$lib/shared/presentation/calendar';
import {
	buildDailyCalendarMonth,
	createDailyCalendarService,
	parseCalendarMonth
} from './daily-calendar-service';

/** `count` consecutive UTC dates starting at `from`. */
function run(from: string, count: number): string[] {
	const start = Date.parse(`${from}T00:00:00Z`);
	return Array.from({ length: count }, (_, i) =>
		new Date(start + i * 86_400_000).toISOString().slice(0, 10)
	);
}

const results = (dates: string[], accuracy = 90) =>
	dates.map((challengeDate) => ({ challengeDate, accuracy }));

describe('resolveDailyStreakFreezeDays', () => {
	it('marks a bridged gap as spent', () => {
		const dates = [...run('2026-03-01', 7), '2026-03-09'];
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-09')).toEqual({
			spent: ['2026-03-08'],
			pending: []
		});
	});

	it('marks nothing for a gap larger than the held freezes', () => {
		const dates = [...run('2026-03-01', 7), '2026-03-10'];
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-10')).toEqual({ spent: [], pending: [] });
	});

	it('marks nothing for a gap before any freeze was earned', () => {
		expect(resolveDailyStreakFreezeDays(['2026-03-01', '2026-03-03'], '2026-03-03')).toEqual({
			spent: [],
			pending: []
		});
	});

	it('reports covered missed days as pending, never today', () => {
		const dates = run('2026-03-01', 14);
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-17')).toEqual({
			spent: [],
			pending: ['2026-03-15', '2026-03-16']
		});
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-15').pending).toEqual([]);
		// One day too many: the streak is broken and nothing is covered.
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-18').pending).toEqual([]);
	});

	it('ignores completions after today', () => {
		const dates = [...run('2026-03-01', 7), '2026-03-09'];
		expect(resolveDailyStreakFreezeDays(dates, '2026-03-07')).toEqual({ spent: [], pending: [] });
	});
});

describe('buildDailyCalendarMonth', () => {
	it('spends a freeze earned in the previous month (derived before slicing)', () => {
		// Seven days ending 31 March earn a freeze that bridges 1 April.
		const history = results([...run('2026-03-25', 7), '2026-04-02']);

		const april = buildDailyCalendarMonth(history, '2026-04-02', '2026-04');

		expect(april.days).toEqual([
			{ date: '2026-04-01', status: 'freeze', accuracy: null },
			{ date: '2026-04-02', status: 'completed', accuracy: 90 }
		]);
		expect(april).toMatchObject({ firstMonth: '2026-03', hasHistory: true });
	});

	it('splits pending freezes across a year boundary', () => {
		const history = results(run('2026-12-17', 14));

		const december = buildDailyCalendarMonth(history, '2027-01-02', '2026-12');
		const january = buildDailyCalendarMonth(history, '2027-01-02', '2027-01');

		expect(december.days.at(-1)).toMatchObject({ date: '2026-12-31', status: 'freeze_pending' });
		expect(january.days).toEqual([
			{ date: '2027-01-01', status: 'freeze_pending', accuracy: null }
		]);
	});

	it('handles leap days', () => {
		const history = results([...run('2028-02-22', 7), '2028-03-01']);
		const february = buildDailyCalendarMonth(history, '2028-03-01', '2028-02');
		expect(february.days.map((day) => day.date)).toEqual(run('2028-02-22', 8));
		expect(february.days.at(-1)).toMatchObject({ date: '2028-02-29', status: 'freeze' });
	});

	it('shows exactly the completed days the streak counts, with their accuracy', () => {
		const history = [
			{ challengeDate: '2026-05-01', accuracy: 100 },
			{ challengeDate: '2026-05-05', accuracy: 40 },
			{ challengeDate: '2026-05-20', accuracy: 70 }
		];
		const month = buildDailyCalendarMonth(history, '2026-05-10', '2026-05');
		expect(month.days).toEqual([
			{ date: '2026-05-01', status: 'completed', accuracy: 100 },
			{ date: '2026-05-05', status: 'completed', accuracy: 40 }
		]);
	});

	it('is empty for a new player, starting at the current month', () => {
		expect(buildDailyCalendarMonth([], '2026-05-10', '2026-05')).toEqual({
			month: '2026-05',
			today: '2026-05-10',
			firstMonth: '2026-05',
			hasHistory: false,
			days: []
		});
	});
});

describe('parseCalendarMonth', () => {
	it('defaults to the current UTC month and accepts past months', () => {
		expect(parseCalendarMonth(null, '2026-05-10')).toBe('2026-05');
		expect(parseCalendarMonth('2026-05', '2026-05-10')).toBe('2026-05');
		expect(parseCalendarMonth('2000-01', '2026-05-10')).toBe('2000-01');
	});

	it.each([
		'',
		'2026',
		'2026-5',
		'2026-13',
		'2026-00',
		'2026-05-01',
		' 2026-05',
		'2026-05\n',
		'2026-06',
		'2027-01',
		'1999-12',
		'abcd-ef'
	])('rejects %j with a 400', (value) => {
		expect(() => parseCalendarMonth(value, '2026-05-10')).toThrow(
			expect.objectContaining({ status: 400 })
		);
	});
});

describe('createDailyCalendarService', () => {
	it('does not query without an identity', async () => {
		const repo = { listCompletedDailyResults: vi.fn(async () => []) };
		const month = await createDailyCalendarService(repo).getMonth(null, '2026-05-10', '2026-05');
		expect(repo.listCompletedDailyResults).not.toHaveBeenCalled();
		expect(month.hasHistory).toBe(false);
	});
});

describe('calendar month helpers', () => {
	it('shifts across year boundaries', () => {
		expect(shiftMonth('2026-01', -1)).toBe('2025-12');
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
	});

	it('builds Monday-first weeks', () => {
		// 1 December 2026 is a Tuesday.
		const weeks = buildMonthGrid('2026-12');
		expect(weeks[0]).toEqual([null, '2026-12-01', ...run('2026-12-02', 5)]);
		expect(weeks.every((week) => week.length === 7)).toBe(true);
		expect(weeks.flat().filter(Boolean)).toHaveLength(31);
		expect(buildMonthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29);
		expect(buildMonthGrid('2026-02').flat().filter(Boolean)).toHaveLength(28);
	});
});
