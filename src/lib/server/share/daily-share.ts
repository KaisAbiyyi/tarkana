import {
	DAILY_NUMBER_EPOCH,
	DAILY_SHARE_FAST_RATIO,
	type DailyShareTile
} from '$lib/shared/constants/daily-share';
import { toUtcDayNumber } from '$lib/server/streak/daily-streak';
import type { Translator } from '$lib/i18n';

/** Day 1 is the epoch itself. */
export function dailyNumber(challengeDate: string): number {
	return toUtcDayNumber(challengeDate) - toUtcDayNumber(DAILY_NUMBER_EPOCH) + 1;
}

/** Tiles in question order, from stored (server-timed, server-judged) answers only. */
export function dailyShareTiles(
	questions: readonly { id: string; orderIndex: number; timeLimitSeconds: number }[],
	answers: readonly {
		sessionQuestionId: string;
		isCorrect: boolean;
		timeSpentSeconds: number;
	}[]
): DailyShareTile[] {
	const byQuestion = new Map(answers.map((answer) => [answer.sessionQuestionId, answer]));

	return [...questions]
		.sort((a, b) => a.orderIndex - b.orderIndex)
		.map((question) => {
			const answer = byQuestion.get(question.id);
			if (!answer?.isCorrect) return 'miss';
			return answer.timeSpentSeconds <= question.timeLimitSeconds * DAILY_SHARE_FAST_RATIO
				? 'fast'
				: 'slow';
		});
}

/**
 * "Top X%" for a ranked participant: position over participants, rounded up, so the best
 * rank is never "top 0%". Null when unranked or when nobody else is on the board.
 */
export function dailyPercentile(position: number | null, participants: number): number | null {
	if (position === null || participants < 2) return null;
	// The position and the count are read separately, so keep the result in range.
	return Math.min(100, Math.max(1, Math.ceil((position * 100) / participants)));
}

export function buildDailyShareText(
	t: Translator,
	input: {
		number: number;
		tiles: readonly DailyShareTile[];
		streak: number;
		percentile: number | null;
		shareUrl: string;
	}
): string {
	const correct = input.tiles.filter((tile) => tile !== 'miss').length;
	const headline = [
		t('share.grid.header', { number: input.number }),
		`${correct}/${input.tiles.length}`,
		...(input.streak > 0 ? [t('share.grid.streak', { streak: input.streak })] : [])
	].join(' · ');

	return [
		headline,
		...(input.percentile === null
			? []
			: [t('share.grid.percentile', { percent: input.percentile })]),
		input.shareUrl
	].join('\n');
}
