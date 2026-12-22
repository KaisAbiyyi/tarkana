/**
 * Daily Challenge history calendar contract (`GET /api/challenge/daily/calendar`).
 * Everything is derived server-side; clients treat it as display-only.
 */

/**
 * - `completed`: the official daily was completed (same days the streak counts).
 * - `freeze`: missed, and a freeze was spent to keep the streak.
 * - `freeze_pending`: missed, covered by a held freeze that is only spent when the
 *   player next completes a daily.
 */
export type DailyCalendarDayStatus = 'completed' | 'freeze' | 'freeze_pending';

export interface DailyCalendarDayDto {
	/** UTC `YYYY-MM-DD`. */
	date: string;
	status: DailyCalendarDayStatus;
	/** 0-100 for `completed`, otherwise null. */
	accuracy: number | null;
}

export interface DailyCalendarMonthDto {
	/** UTC `YYYY-MM` being shown. */
	month: string;
	/** Server's UTC `YYYY-MM-DD`. */
	today: string;
	/** Earliest month worth showing: that of the first completion, else the current one. */
	firstMonth: string;
	/** False until the player has completed a daily. */
	hasHistory: boolean;
	/** Only days with something to mark, ascending. */
	days: DailyCalendarDayDto[];
}
