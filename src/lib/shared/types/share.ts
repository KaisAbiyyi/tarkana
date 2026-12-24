import type { DailyShareTile } from '$lib/shared/constants/daily-share';

/**
 * Spoiler-free share of one official daily. This is an allow-list: never add anything that
 * identifies or describes a question or an answer.
 */
export interface DailyShareDto {
	/** The full text to copy, ending with the public share link. */
	text: string;
	number: number;
	/** In question order. */
	tiles: DailyShareTile[];
	/** 0 when there is no streak to show. */
	streak: number;
	/** Current "top X%" of today's daily leaderboard, or null when it would be meaningless. */
	percentile: number | null;
}
