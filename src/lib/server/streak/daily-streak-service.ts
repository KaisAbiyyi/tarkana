import type {
	DailyRepository,
	DailyStreakIdentity
} from '$lib/server/db/repositories/daily-repository';
import type { DailyStreakDto, DailyStreakResultDto } from '$lib/shared/types/streak';
import { getAnalyticsService } from '$lib/server/analytics/analytics-service';
import {
	DAILY_STREAK_MAX_FREEZES,
	DAILY_STREAK_RULES_VERSION,
	evaluateDailyStreak,
	foldDailyStreak,
	resolveDailyStreakTransition,
	resolveNextMilestone
} from './daily-streak';

export interface TrackDailyStreakUpdateInput {
	identity: DailyStreakIdentity;
	completedDate: string;
	distinctId: string;
	userId: string | null;
	isGuest: boolean;
}

export interface DailyStreakService {
	/** Streak as seen on `today` (UTC). A null identity has no history. */
	getStreak(identity: DailyStreakIdentity | null, today: string): Promise<DailyStreakDto>;
	/**
	 * Streak feedback for a daily session's result screen, or null when there is
	 * nothing to celebrate: not an official counted completion, or an old one.
	 * The caller must already have checked session ownership and suspicion.
	 * Never throws.
	 */
	getResultStreak(sessionId: string, today: string): Promise<DailyStreakResultDto | null>;
	/** Records `daily_streak_updated` for a daily completed just now. Never throws. */
	trackStreakUpdate(input: TrackDailyStreakUpdateInput): Promise<void>;
}

export function createDailyStreakService(dailyRepository: DailyRepository): DailyStreakService {
	return {
		async getStreak(identity, today) {
			const dates = identity ? await dailyRepository.listCompletedDailyDates(identity) : [];
			return evaluateDailyStreak(dates, today);
		},

		async getResultStreak(sessionId, today) {
			try {
				const attempt = await dailyRepository.findAttemptBySessionId(sessionId);
				// A demoted duplicate is unofficial even though its date may be counted
				// through the official attempt, so check this attempt itself.
				if (!attempt || attempt.status !== 'completed' || !attempt.isOfficial) return null;

				const identity: DailyStreakIdentity | null = attempt.userId
					? { userId: attempt.userId }
					: attempt.guestTokenHash
						? { guestTokenHash: attempt.guestTokenHash }
						: null;
				const daily = await dailyRepository.findDailyChallengeById(attempt.dailyChallengeId);
				if (!identity || !daily) return null;

				const date = daily.challengeDate;
				// A daily started before midnight and finished after it is still fresh.
				const completedOn = attempt.completedAt?.toISOString().slice(0, 10);
				if (date !== today && completedOn !== today) return null;

				const dates = await dailyRepository.listCompletedDailyDates(identity);
				// Must be the newest counted day, otherwise it is history.
				if (dates.at(-1) !== date) return null;

				const transition = resolveDailyStreakTransition(dates, date);
				return {
					...transition,
					freezesAvailable: foldDailyStreak(dates).freezesAvailable,
					maxFreezes: DAILY_STREAK_MAX_FREEZES,
					nextMilestone: resolveNextMilestone(transition.streakLength)
				};
			} catch {
				// The result screen must still render without streak feedback.
				return null;
			}
		},

		async trackStreakUpdate(input) {
			try {
				const dates = await dailyRepository.listCompletedDailyDates(input.identity);
				// Suspicious or unofficial completions are excluded from the streak, so
				// there is nothing to report.
				if (!dates.includes(input.completedDate)) return;

				const transition = resolveDailyStreakTransition(dates, input.completedDate);
				await getAnalyticsService().track({
					distinctId: input.distinctId,
					userId: input.userId,
					event: 'daily_streak_updated',
					properties: {
						outcome: transition.outcome,
						streak_length: transition.streakLength,
						previous_streak_length: transition.previousStreak,
						freezes_used: transition.freezesUsed,
						freeze_earned: transition.freezeEarned,
						milestone_reached: transition.milestoneReached,
						is_guest: input.isGuest,
						rules_version: DAILY_STREAK_RULES_VERSION
					}
				});
			} catch {
				// Analytics must never break challenge completion.
			}
		}
	};
}
