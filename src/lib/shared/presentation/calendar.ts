/** UTC month helpers shared by the calendar endpoint and component (ADR-0002). */

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string): boolean {
	return MONTH_PATTERN.test(value);
}

export function shiftMonth(month: string, delta: number): string {
	const [year, index] = month.split('-').map(Number);
	return new Date(Date.UTC(year, index - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** Weeks of a month, Monday first. `null` pads days that belong to other months. */
export function buildMonthGrid(month: string): (string | null)[][] {
	const [year, index] = month.split('-').map(Number);
	const length = new Date(Date.UTC(year, index, 0)).getUTCDate();
	const offset = (new Date(Date.UTC(year, index - 1, 1)).getUTCDay() + 6) % 7;

	const cells: (string | null)[] = Array.from({ length: offset }, () => null);
	for (let day = 1; day <= length; day += 1) {
		cells.push(`${month}-${String(day).padStart(2, '0')}`);
	}
	while (cells.length % 7 !== 0) cells.push(null);

	return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

export type AccuracyTier = 'high' | 'mid' | 'low';

/** Expects a rounded 0-100 percentage so the tier always matches the printed number. */
export function accuracyTier(percent: number): AccuracyTier {
	if (percent >= 80) return 'high';
	return percent >= 50 ? 'mid' : 'low';
}
