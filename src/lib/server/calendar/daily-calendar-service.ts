import type {
	CompletedDailyResult,
	DailyRepository,
	DailyStreakIdentity
} from '$lib/server/db/repositories/daily-repository';
import { badRequest } from '$lib/server/errors';
import { resolveDailyStreakFreezeDays } from '$lib/server/streak/daily-streak';
import { isMonthKey } from '$lib/shared/presentation/calendar';
import type { DailyCalendarDayDto, DailyCalendarMonthDto } from '$lib/shared/types/daily-calendar';

/** No Tarkana daily predates this, so older requests are never legitimate. */
export const DAILY_CALENDAR_MIN_MONTH = '2000-01';

/** Validates the client-supplied `month`; absent means the current UTC month. */
export function parseCalendarMonth(value: string | null, today: string): string {
	const currentMonth = today.slice(0, 7);
	if (value === null) return currentMonth;
	if (!isMonthKey(value) || value < DAILY_CALENDAR_MIN_MONTH || value > currentMonth) {
		throw badRequest('month must be a past or current UTC month formatted as YYYY-MM');
	}
	return value;
}

/**
 * Derives one month from the full history. Freeze coverage depends on every
 * earlier completion, so slicing to the month happens last.
 */
export function buildDailyCalendarMonth(
	results: readonly CompletedDailyResult[],
	today: string,
	month: string
): DailyCalendarMonthDto {
	const history = results.filter((result) => result.challengeDate <= today);
	const freezes = resolveDailyStreakFreezeDays(
		history.map((result) => result.challengeDate),
		today
	);

	const days: DailyCalendarDayDto[] = [
		...history.map((result) => ({
			date: result.challengeDate,
			status: 'completed' as const,
			accuracy: result.accuracy
		})),
		...freezes.spent.map((date) => ({ date, status: 'freeze' as const, accuracy: null })),
		...freezes.pending.map((date) => ({ date, status: 'freeze_pending' as const, accuracy: null }))
	];

	return {
		month,
		today,
		firstMonth: history[0]?.challengeDate.slice(0, 7) ?? today.slice(0, 7),
		hasHistory: history.length > 0,
		days: days
			.filter((day) => day.date.startsWith(`${month}-`))
			.sort((a, b) => a.date.localeCompare(b.date))
	};
}

export interface DailyCalendarService {
	/** A null identity has no history. */
	getMonth(
		identity: DailyStreakIdentity | null,
		today: string,
		month: string
	): Promise<DailyCalendarMonthDto>;
}

export function createDailyCalendarService(
	dailyRepository: Pick<DailyRepository, 'listCompletedDailyResults'>
): DailyCalendarService {
	return {
		async getMonth(identity, today, month) {
			const results = identity ? await dailyRepository.listCompletedDailyResults(identity) : [];
			return buildDailyCalendarMonth(results, today, month);
		}
	};
}
