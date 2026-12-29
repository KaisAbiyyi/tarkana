import {
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	inArray,
	isNotNull,
	isNull,
	lt,
	max,
	notInArray,
	sql
} from 'drizzle-orm';
import { getDb, type Database } from '$lib/server/db';
import { hashGuestToken } from '$lib/server/sessions/guest-token';
import {
	categories,
	challengeConfigs,
	challengeDuels,
	challengeSessions,
	dailyChallengeAttempts,
	duelParticipants,
	questionRules,
	sessionAnswers,
	sessionCategoryMasteryChanges,
	sessionQuestions,
	userCategoryMastery,
	usersProfile,
	type Category,
	type ChallengeConfig,
	type ChallengeSession,
	type NewChallengeSession,
	type NewSessionAnswer,
	type NewSessionQuestion,
	type QuestionRule,
	type SessionAnswer,
	type SessionCategoryMasteryChange,
	type SessionQuestion,
	type UserCategoryMastery
} from '$lib/server/db/schema';
import {
	calculateCategoryMasteryUpdate,
	isMasteryEligibleChallengeType,
	MASTERY_RATING_VERSION,
	resolveInitialCategoryMasteryPrior
} from '$lib/server/scoring/mastery';
import type { ChallengeType, QuestionType } from '$lib/shared/constants/challenge';

export type SessionRepository = {
	createSession(session: NewChallengeSession): Promise<ChallengeSession>;
	addQuestions(questions: NewSessionQuestion[]): Promise<SessionQuestion[]>;
	/** Returns null, writing nothing, when the question already has an answer. */
	addAnswer(answer: NewSessionAnswer): Promise<SessionAnswer | null>;
	listActiveCategories(): Promise<Category[]>;
	listActiveQuestionRules(): Promise<QuestionRule[]>;
	findActiveConfig(
		challengeType: ChallengeSession['challengeType']
	): Promise<ChallengeConfig | null>;
	findSessionById(sessionId: string): Promise<ChallengeSession | null>;
	findOwnedSession(sessionId: string, userId: string): Promise<ChallengeSession | null>;
	findGuestSession(sessionId: string, guestToken: string): Promise<ChallengeSession | null>;
	listSessionQuestions(sessionId: string): Promise<SessionQuestion[]>;
	listSessionAnswers(sessionId: string, userId?: string): Promise<SessionAnswer[]>;
	findQuestionById(questionId: string): Promise<SessionQuestion | null>;
	findAnswerForQuestion(questionId: string, userId?: string): Promise<SessionAnswer | null>;
	listHistory(input: ListHistoryInput): Promise<{
		items: (ChallengeSession & { mode: 'mixed' | QuestionType; validAchievements: string[] })[];
		total: number;
		summary: {
			totalCompleted: number;
			bestScore: number;
			averageAccuracy: number;
			totalRatingDelta: number | null;
			averageTimeSeconds: number;
		};
		filterCounts: Record<string, number>;
	}>;
	getDashboardStats(userId: string): Promise<DashboardSessionStats>;
	markCompleted(input: CompleteSessionInput): Promise<ChallengeSession>;
	completeSessionAndUpdateProfile(input: CompleteSessionAndProfileInput): Promise<ChallengeSession>;
	findActiveSession(userId: string): Promise<ChallengeSession | null>;
	findActiveGuestSession(guestToken: string): Promise<ChallengeSession | null>;
	findLatestGuestSession(guestToken: string): Promise<ChallengeSession | null>;
	claimGuestSession(input: ClaimGuestSessionInput): Promise<ClaimGuestSessionResult>;
	claimAllGuestSessions(input: ClaimAllGuestSessionsInput): Promise<ClaimAllGuestSessionsResult>;
	pruneStaleGuestSessions(olderThanDays?: number): Promise<{ deletedCount: number }>;
	abandonSession(sessionId: string): Promise<void>;
	touchSessionUpdatedAt(sessionId: string): Promise<void>;
	listUserCategoryMastery(userId: string): Promise<UserCategoryMastery[]>;
	listSessionCategoryMasteryChanges(sessionId: string): Promise<SessionCategoryMasteryChange[]>;
};

export type ClaimGuestSessionInput = {
	sessionId: string;
	guestToken: string;
	userId: string;
};

export type ClaimGuestSessionResult = {
	session: ChallengeSession;
	profileRating: number;
	profileRank: ChallengeSession['rankAfter'];
	alreadyClaimed?: boolean;
};

export type ClaimAllGuestSessionsInput = {
	guestToken: string;
	userId: string;
	specificSessionId?: string;
};

export type ClaimAllGuestSessionsResult = {
	claimedSessions: ChallengeSession[];
	primarySession: ChallengeSession | null;
	profileRating: number;
	profileRank: ChallengeSession['rankAfter'];
	isProvisional: boolean;
	alreadyClaimed?: boolean;
};

export type ListHistoryInput = {
	userId: string;
	limit: number;
	offset: number;
	filter?: string | null;
};

export type DashboardSessionStats = {
	totalCompleted: number;
	bestScore: number;
	averageAccuracy: number;
	averageSolveTimeSeconds: number;
	totalRatingDelta: number;
	recentSessions: ChallengeSession[];
};

export type CompleteSessionInput = {
	sessionId: string;
	totalScore: number;
	accuracy: number;
	totalTimeSeconds: number;
	averageTimeSeconds: number;
	ratingAfter: number;
	ratingDelta: number;
	rankAfter: ChallengeSession['rankAfter'];
	isSuspicious: boolean;
	suspiciousReason?: string | null;
};

export type CompleteSessionAndProfileInput = CompleteSessionInput & {
	userId: string;
	profileRating: number;
	profileRank: ChallengeSession['rankAfter'];
};

export function isCompetitiveSessionFilter(table = challengeSessions) {
	return and(
		eq(table.status, 'completed'),
		eq(table.isSuspicious, false),
		isNull(table.claimedAt),
		notInArray(table.challengeType, ['daily', 'duel'])
	);
}

export function createSessionRepository(database: Database = getDb()): SessionRepository {
	return {
		async createSession(session) {
			const data = {
				...session,
				guestToken: session.guestToken ? hashGuestToken(session.guestToken) : null
			};
			const [createdSession] = await database.insert(challengeSessions).values(data).returning();
			if (!createdSession) throw new Error('Could not create session');
			return createdSession;
		},

		async addQuestions(questions) {
			if (questions.length === 0) return [];
			return database.insert(sessionQuestions).values(questions).returning();
		},

		async addAnswer(answer) {
			const [createdAnswer] = await database
				.insert(sessionAnswers)
				.values(answer)
				.onConflictDoNothing({ target: sessionAnswers.sessionQuestionId })
				.returning();
			return createdAnswer ?? null;
		},

		async listActiveCategories() {
			return database.select().from(categories).where(eq(categories.isActive, true));
		},

		async listActiveQuestionRules() {
			return database.select().from(questionRules).where(eq(questionRules.isActive, true));
		},

		async findActiveConfig(challengeType) {
			const [config] = await database
				.select()
				.from(challengeConfigs)
				.where(
					and(
						eq(challengeConfigs.challengeType, challengeType),
						eq(challengeConfigs.isActive, true)
					)
				)
				.orderBy(desc(challengeConfigs.createdAt))
				.limit(1);

			return config ?? null;
		},

		async findSessionById(sessionId) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(eq(challengeSessions.id, sessionId))
				.limit(1);

			return session ?? null;
		},

		async findOwnedSession(sessionId, userId) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(and(eq(challengeSessions.id, sessionId), eq(challengeSessions.userId, userId)))
				.limit(1);

			return session ?? null;
		},

		async findGuestSession(sessionId, guestToken) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(
					and(
						eq(challengeSessions.id, sessionId),
						eq(challengeSessions.guestToken, hashGuestToken(guestToken))
					)
				)
				.limit(1);

			return session ?? null;
		},

		async listSessionQuestions(sessionId) {
			return database
				.select()
				.from(sessionQuestions)
				.where(eq(sessionQuestions.sessionId, sessionId))
				.orderBy(asc(sessionQuestions.orderIndex));
		},

		async listSessionAnswers(sessionId, userId) {
			const conditions = [eq(sessionQuestions.sessionId, sessionId)];
			if (userId) {
				conditions.push(eq(sessionAnswers.userId, userId));
			}

			return database
				.select({
					id: sessionAnswers.id,
					sessionQuestionId: sessionAnswers.sessionQuestionId,
					userId: sessionAnswers.userId,
					selectedAnswer: sessionAnswers.selectedAnswer,
					isCorrect: sessionAnswers.isCorrect,
					timeSpentSeconds: sessionAnswers.timeSpentSeconds,
					scoreEarned: sessionAnswers.scoreEarned,
					createdAt: sessionAnswers.createdAt
				})
				.from(sessionAnswers)
				.innerJoin(sessionQuestions, eq(sessionAnswers.sessionQuestionId, sessionQuestions.id))
				.where(and(...conditions))
				.orderBy(asc(sessionAnswers.createdAt));
		},

		async findQuestionById(questionId) {
			const [question] = await database
				.select()
				.from(sessionQuestions)
				.where(eq(sessionQuestions.id, questionId))
				.limit(1);

			return question ?? null;
		},

		async findAnswerForQuestion(questionId, userId) {
			const conditions = [eq(sessionAnswers.sessionQuestionId, questionId)];
			if (userId) {
				conditions.push(eq(sessionAnswers.userId, userId));
			}

			const [answer] = await database
				.select()
				.from(sessionAnswers)
				.where(and(...conditions))
				.limit(1);

			return answer ?? null;
		},

		async listHistory({ userId, limit, offset, filter }) {
			const queryConditions = [
				eq(challengeSessions.userId, userId),
				eq(challengeSessions.status, 'completed')
			];
			if (filter && filter !== 'all') {
				if (
					['number_sequence', 'symbol_pattern', 'mini_deduction', 'memory_pattern'].includes(filter)
				) {
					queryConditions.push(
						eq(challengeSessions.challengeType, 'mode'),
						exists(
							database
								.select()
								.from(sessionQuestions)
								.where(
									and(
										eq(sessionQuestions.sessionId, challengeSessions.id),
										eq(sessionQuestions.questionType, filter as QuestionType)
									)
								)
						)
					);
				} else {
					queryConditions.push(eq(challengeSessions.challengeType, filter as ChallengeType));
				}
			}

			const items = await database
				.select()
				.from(challengeSessions)
				.where(and(...queryConditions))
				.orderBy(desc(challengeSessions.createdAt))
				.limit(limit)
				.offset(offset);

			const [totalRow] = await database
				.select({ value: count() })
				.from(challengeSessions)
				.where(and(...queryConditions));

			const modeItems = items.filter((i) => i.challengeType === 'mode');
			const modeMap = new Map<string, QuestionType>();
			if (modeItems.length > 0) {
				const modes = await database
					.selectDistinct({
						sessionId: sessionQuestions.sessionId,
						questionType: sessionQuestions.questionType
					})
					.from(sessionQuestions)
					.where(
						inArray(
							sessionQuestions.sessionId,
							modeItems.map((i) => i.id)
						)
					);
				for (const m of modes) {
					if (m.sessionId) modeMap.set(m.sessionId, m.questionType);
				}
			}

			const itemsWithMode = items.map((item) => ({
				...item,
				mode: modeMap.get(item.id) ?? 'mixed'
			})) as (ChallengeSession & { mode: 'mixed' | QuestionType })[];

			const [aggregate] = await database
				.select({
					totalCompleted: count(),
					bestScore: max(challengeSessions.totalScore),
					averageAccuracy: sql<number>`coalesce(avg(${challengeSessions.accuracy}), 0)`,
					averageTimeSeconds: sql<number>`coalesce(avg(${challengeSessions.averageTimeSeconds}), 0)`
				})
				.from(challengeSessions)
				.where(
					and(
						...queryConditions,
						eq(challengeSessions.status, 'completed'),
						eq(challengeSessions.isSuspicious, false)
					)
				);

			// Calculate filter counts and achievements
			const allSessions = await database
				.select({
					id: challengeSessions.id,
					challengeType: challengeSessions.challengeType,
					totalQuestions: challengeSessions.totalQuestions,
					totalScore: challengeSessions.totalScore,
					accuracy: challengeSessions.accuracy,
					averageTimeSeconds: challengeSessions.averageTimeSeconds,
					status: challengeSessions.status,
					isSuspicious: challengeSessions.isSuspicious,
					ratingBefore: challengeSessions.ratingBefore,
					ratingAfter: challengeSessions.ratingAfter,
					ratingDelta: challengeSessions.ratingDelta,
					rankBefore: challengeSessions.rankBefore,
					rankAfter: challengeSessions.rankAfter,
					createdAt: challengeSessions.createdAt
				})
				.from(challengeSessions)
				.where(and(eq(challengeSessions.userId, userId), eq(challengeSessions.status, 'completed')))
				.orderBy(desc(challengeSessions.createdAt));

			const modeSessionIds = allSessions.filter((s) => s.challengeType === 'mode').map((s) => s.id);
			let modes: { sessionId: string; questionType: QuestionType }[] = [];

			if (modeSessionIds.length > 0) {
				modes = await database
					.selectDistinct({
						sessionId: sessionQuestions.sessionId,
						questionType: sessionQuestions.questionType
					})
					.from(sessionQuestions)
					.where(inArray(sessionQuestions.sessionId, modeSessionIds));
			}

			const filterCounts: Record<string, number> = {
				all: allSessions.length,
				mixed: 0,
				number_sequence: 0,
				symbol_pattern: 0,
				mini_deduction: 0,
				memory_pattern: 0
			};

			for (const s of allSessions) {
				if (s.challengeType === 'mode') {
					const qt = modes.find((m) => m.sessionId === s.id)?.questionType;
					if (qt && filterCounts[qt] !== undefined) {
						filterCounts[qt]++;
					} else {
						filterCounts.mixed++;
					}
				} else {
					filterCounts.mixed++;
				}
			}

			// Add achievements to itemsWithMode
			const allCompleted = allSessions
				.map((s) => ({ ...s, mode: modeMap.get(s.id) ?? 'mixed' }))
				.filter((s) => s.status === 'completed' && !s.isSuspicious);

			// Calculate total rating delta from valid sessions in current filter
			let filteredTotalRatingDelta: number | null = null;
			const validFilteredSessions = allCompleted.filter((s) => {
				if (filter && filter !== 'all') {
					if (
						['number_sequence', 'symbol_pattern', 'mini_deduction', 'memory_pattern'].includes(
							filter
						)
					) {
						return s.mode === filter;
					}
					return s.challengeType === filter;
				}
				return true;
			});

			const rankedSessions = validFilteredSessions.filter(
				(s) => s.rankBefore !== 'Unranked' || s.rankAfter !== 'Unranked'
			);

			if (rankedSessions.length > 0) {
				// Sort chronological to find actual net change
				const chrono = [...rankedSessions].sort(
					(a, b) => a.createdAt.getTime() - b.createdAt.getTime()
				);
				const first = chrono[0];
				const last = chrono[chrono.length - 1];
				// Final rating minus initial rating
				filteredTotalRatingDelta = last.ratingAfter - first.ratingBefore;
			}

			const itemsWithAchievements = itemsWithMode.map((item) => {
				const badges: { label: string; priority: number }[] = [];
				if (item.status !== 'completed' || item.isSuspicious) {
					return { ...item, validAchievements: [] };
				}

				const comparable = allCompleted.filter(
					(c) => c.mode === item.mode && c.totalQuestions === item.totalQuestions
				);
				const olderComparable = comparable.filter(
					(c) => c.createdAt.getTime() < item.createdAt.getTime()
				);

				const prevSession = olderComparable[0];

				if (
					item.ratingDelta > 0 &&
					item.rankAfter !== item.rankBefore &&
					item.rankBefore !== 'Unranked'
				) {
					badges.push({ label: 'new_rank', priority: 1 });
				}

				if (comparable.length > 1) {
					const bestScore = Math.max(...comparable.map((c) => c.totalScore));
					if (item.totalScore > 0 && item.totalScore === bestScore) {
						let label: string;
						if (item.challengeType === 'standard') label = 'best_score_standard';
						else if (item.challengeType === 'quick') label = 'best_score_quick';
						else if (item.challengeType === 'long') label = 'best_score_long';
						else label = 'best_format';
						badges.push({ label, priority: 2 });
					}
				}

				if (prevSession && item.totalScore > prevSession.totalScore) {
					badges.push({ label: 'improved', priority: 3 });
				}

				if (comparable.length > 1) {
					const bestAccuracy = Math.max(...comparable.map((c) => c.accuracy));
					if (item.accuracy > 0 && item.accuracy === bestAccuracy) {
						const olderWithBest = olderComparable.find((c) => c.accuracy === bestAccuracy);
						if (olderWithBest) {
							badges.push({ label: 'tied_best_accuracy', priority: 6 });
						} else {
							badges.push({ label: 'best_accuracy', priority: 4 });
						}
					}

					const bestTime = Math.min(...comparable.map((c) => c.averageTimeSeconds));
					if (item.averageTimeSeconds > 0 && item.averageTimeSeconds === bestTime) {
						badges.push({ label: 'fastest_time', priority: 5 });
					}
				}

				badges.sort((a, b) => a.priority - b.priority);
				return { ...item, validAchievements: badges.slice(0, 2).map((b) => b.label) };
			});

			return {
				items: itemsWithAchievements,
				total: totalRow?.value ?? 0,
				summary: {
					totalCompleted: aggregate?.totalCompleted ?? 0,
					bestScore: aggregate?.bestScore ?? 0,
					averageAccuracy: aggregate?.averageAccuracy ?? 0,
					totalRatingDelta: filteredTotalRatingDelta,
					averageTimeSeconds: aggregate?.averageTimeSeconds ?? 0
				},
				filterCounts
			};
		},

		async getDashboardStats(userId) {
			const [aggregate] = await database
				.select({
					totalCompleted: count(),
					bestScore: max(challengeSessions.totalScore),
					averageAccuracy: sql<number>`coalesce(avg(${challengeSessions.accuracy}), 0)`,
					averageSolveTimeSeconds: sql<number>`coalesce(avg(${challengeSessions.averageTimeSeconds}), 0)`,
					totalRatingDelta: sql<number>`coalesce(sum(${challengeSessions.ratingDelta}), 0)`
				})
				.from(challengeSessions)
				.where(
					and(eq(challengeSessions.userId, userId), isCompetitiveSessionFilter(challengeSessions))
				);

			const recentSessions = await database
				.select()
				.from(challengeSessions)
				.where(eq(challengeSessions.userId, userId))
				.orderBy(desc(challengeSessions.createdAt))
				.limit(5);

			return {
				totalCompleted: aggregate?.totalCompleted ?? 0,
				bestScore: aggregate?.bestScore ?? 0,
				averageAccuracy: Number(aggregate?.averageAccuracy ?? 0),
				averageSolveTimeSeconds: Number(aggregate?.averageSolveTimeSeconds ?? 0),
				totalRatingDelta: Number(aggregate?.totalRatingDelta ?? 0),
				recentSessions
			};
		},

		async markCompleted(input) {
			return database.transaction(async (tx) => {
				const [updatedSession] = await tx
					.update(challengeSessions)
					.set({
						status: 'completed',
						totalScore: input.totalScore,
						accuracy: input.accuracy,
						totalTimeSeconds: input.totalTimeSeconds,
						averageTimeSeconds: input.averageTimeSeconds,
						ratingAfter: input.ratingAfter,
						ratingDelta: input.ratingDelta,
						rankAfter: input.rankAfter,
						isSuspicious: input.isSuspicious,
						suspiciousReason: input.suspiciousReason ?? null,
						completedAt: new Date()
					})
					.where(eq(challengeSessions.id, input.sessionId))
					.returning();

				if (!updatedSession) throw new Error('Could not complete session');

				if (updatedSession.challengeType === 'daily') {
					await tx
						.update(dailyChallengeAttempts)
						.set({
							status: 'completed',
							score: input.totalScore,
							accuracy: input.accuracy,
							totalTimeSeconds: input.totalTimeSeconds,
							completedAt: new Date()
						})
						.where(eq(dailyChallengeAttempts.sessionId, input.sessionId));
				} else if (updatedSession.challengeType === 'duel') {
					await tx
						.update(duelParticipants)
						.set({
							status: 'completed',
							score: input.totalScore,
							accuracy: input.accuracy,
							totalTimeSeconds: input.totalTimeSeconds,
							isSuspicious: input.isSuspicious,
							completedAt: new Date()
						})
						.where(eq(duelParticipants.sessionId, input.sessionId));
				}

				return updatedSession;
			});
		},

		async completeSessionAndUpdateProfile(input) {
			return database.transaction(async (tx) => {
				// Acquire row-level lock on the session to serialize concurrent finish attempts
				const [currentSession] = await tx
					.select()
					.from(challengeSessions)
					.where(
						and(
							eq(challengeSessions.id, input.sessionId),
							eq(challengeSessions.userId, input.userId)
						)
					)
					.for('update')
					.limit(1);

				if (!currentSession) {
					throw new Error('Could not find session to complete');
				}

				// If already completed (e.g. concurrent winner committed first), return idempotently without mutating
				if (currentSession.status === 'completed') {
					return currentSession;
				}

				if (currentSession.status !== 'in_progress') {
					throw new Error(`Cannot complete session with status: ${currentSession.status}`);
				}

				const isDaily = currentSession.challengeType === 'daily';
				const isDuel = currentSession.challengeType === 'duel';
				const isUnrated = isDaily || isDuel;
				const finalRatingDelta = isUnrated ? 0 : input.ratingDelta;
				const finalRatingAfter = isUnrated ? currentSession.ratingBefore : input.ratingAfter;
				const finalRankAfter = isUnrated ? currentSession.rankBefore : input.rankAfter;

				const [updatedSession] = await tx
					.update(challengeSessions)
					.set({
						status: 'completed',
						totalScore: input.totalScore,
						accuracy: input.accuracy,
						totalTimeSeconds: input.totalTimeSeconds,
						averageTimeSeconds: input.averageTimeSeconds,
						ratingAfter: finalRatingAfter,
						ratingDelta: finalRatingDelta,
						rankAfter: finalRankAfter,
						isSuspicious: input.isSuspicious,
						suspiciousReason: input.suspiciousReason ?? null,
						completedAt: new Date()
					})
					.where(
						and(
							eq(challengeSessions.id, input.sessionId),
							eq(challengeSessions.status, 'in_progress')
						)
					)
					.returning();

				if (!updatedSession) {
					throw new Error('Could not complete session');
				}

				if (isDaily) {
					// Atomic update of daily_challenge_attempt inside this single transaction
					await tx
						.update(dailyChallengeAttempts)
						.set({
							status: 'completed',
							score: input.totalScore,
							accuracy: input.accuracy,
							totalTimeSeconds: input.totalTimeSeconds,
							completedAt: new Date()
						})
						.where(eq(dailyChallengeAttempts.sessionId, input.sessionId));
				} else if (isDuel) {
					// Atomic update of duel_participants inside this single transaction
					await tx
						.update(duelParticipants)
						.set({
							status: 'completed',
							score: input.totalScore,
							accuracy: input.accuracy,
							totalTimeSeconds: input.totalTimeSeconds,
							isSuspicious: input.isSuspicious,
							completedAt: new Date()
						})
						.where(eq(duelParticipants.sessionId, input.sessionId));
				} else {
					// Daily Challenge and Duel must NEVER modify competitive Logic Rating or rank!
					await tx
						.update(usersProfile)
						.set({ rating: input.profileRating, rank: input.profileRank })
						.where(eq(usersProfile.id, input.userId));
				}

				if (
					isMasteryEligibleChallengeType(currentSession.challengeType) &&
					!input.isSuspicious &&
					!currentSession.claimedAt &&
					input.userId
				) {
					const sQuestions = await tx
						.select()
						.from(sessionQuestions)
						.where(eq(sessionQuestions.sessionId, input.sessionId))
						.orderBy(asc(sessionQuestions.orderIndex));

					const sAnswers = await tx
						.select({
							sessionQuestionId: sessionAnswers.sessionQuestionId,
							isCorrect: sessionAnswers.isCorrect
						})
						.from(sessionAnswers)
						.innerJoin(sessionQuestions, eq(sessionAnswers.sessionQuestionId, sessionQuestions.id))
						.where(
							and(
								eq(sessionQuestions.sessionId, input.sessionId),
								eq(sessionAnswers.userId, input.userId)
							)
						);

					const answerMap = new Map(sAnswers.map((a) => [a.sessionQuestionId, a]));

					const questionsByType = new Map<
						QuestionType,
						Array<{ difficultyScore: number; isCorrect: boolean }>
					>();

					for (const q of sQuestions) {
						const ans = answerMap.get(q.id);
						if (!ans) continue;
						const list = questionsByType.get(q.questionType) ?? [];
						list.push({
							difficultyScore: q.difficultyScore,
							isCorrect: ans.isCorrect
						});
						questionsByType.set(q.questionType, list);
					}

					for (const [qType, qList] of questionsByType.entries()) {
						if (qList.length === 0) continue;

						const [existingMastery] = await tx
							.select()
							.from(userCategoryMastery)
							.where(
								and(
									eq(userCategoryMastery.userId, input.userId),
									eq(userCategoryMastery.questionType, qType)
								)
							)
							.for('update')
							.limit(1);

						const initialPrior = resolveInitialCategoryMasteryPrior(currentSession.ratingBefore);
						const currentRating = existingMastery?.rating ?? initialPrior;
						const totalQuestions = existingMastery?.totalQuestions ?? 0;
						const totalSessions = existingMastery?.totalSessions ?? 0;

						const updateResult = calculateCategoryMasteryUpdate({
							currentRating,
							totalQuestions,
							totalSessions,
							questions: qList
						});

						await tx
							.insert(sessionCategoryMasteryChanges)
							.values({
								sessionId: input.sessionId,
								userId: input.userId,
								questionType: qType,
								ratingBefore: updateResult.ratingBefore,
								ratingAfter: updateResult.ratingAfter,
								ratingDelta: updateResult.ratingDelta,
								ratedQuestions: updateResult.ratedQuestions,
								correctAnswers: updateResult.correctAnswers
							})
							.onConflictDoNothing({
								target: [
									sessionCategoryMasteryChanges.sessionId,
									sessionCategoryMasteryChanges.questionType
								]
							});

						if (existingMastery) {
							await tx
								.update(userCategoryMastery)
								.set({
									rating: updateResult.ratingAfter,
									totalQuestions: existingMastery.totalQuestions + updateResult.ratedQuestions,
									correctAnswers: existingMastery.correctAnswers + updateResult.correctAnswers,
									totalSessions: existingMastery.totalSessions + 1,
									updatedAt: new Date()
								})
								.where(eq(userCategoryMastery.id, existingMastery.id));
						} else {
							await tx
								.insert(userCategoryMastery)
								.values({
									userId: input.userId,
									questionType: qType,
									rating: updateResult.ratingAfter,
									totalQuestions: updateResult.ratedQuestions,
									correctAnswers: updateResult.correctAnswers,
									totalSessions: 1,
									ratingVersion: MASTERY_RATING_VERSION
								})
								.onConflictDoUpdate({
									target: [userCategoryMastery.userId, userCategoryMastery.questionType],
									set: {
										rating: updateResult.ratingAfter,
										totalQuestions: sql`${userCategoryMastery.totalQuestions} + ${updateResult.ratedQuestions}`,
										correctAnswers: sql`${userCategoryMastery.correctAnswers} + ${updateResult.correctAnswers}`,
										totalSessions: sql`${userCategoryMastery.totalSessions} + 1`,
										updatedAt: new Date()
									}
								});
						}
					}
				}

				return updatedSession;
			});
		},

		async listUserCategoryMastery(userId) {
			return database
				.select()
				.from(userCategoryMastery)
				.where(eq(userCategoryMastery.userId, userId))
				.orderBy(asc(userCategoryMastery.questionType));
		},

		async listSessionCategoryMasteryChanges(sessionId) {
			return database
				.select()
				.from(sessionCategoryMasteryChanges)
				.where(eq(sessionCategoryMasteryChanges.sessionId, sessionId))
				.orderBy(asc(sessionCategoryMasteryChanges.questionType));
		},

		async findActiveSession(userId) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(
					and(eq(challengeSessions.userId, userId), eq(challengeSessions.status, 'in_progress'))
				)
				.orderBy(desc(challengeSessions.createdAt))
				.limit(1);

			return session ?? null;
		},

		async findActiveGuestSession(guestToken) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(
					and(
						eq(challengeSessions.guestToken, hashGuestToken(guestToken)),
						eq(challengeSessions.status, 'in_progress')
					)
				)
				.orderBy(desc(challengeSessions.createdAt))
				.limit(1);

			return session ?? null;
		},

		async findLatestGuestSession(guestToken) {
			const [session] = await database
				.select()
				.from(challengeSessions)
				.where(
					and(
						eq(challengeSessions.guestToken, hashGuestToken(guestToken)),
						isNull(challengeSessions.userId)
					)
				)
				.orderBy(desc(challengeSessions.createdAt))
				.limit(1);

			return session ?? null;
		},

		async claimAllGuestSessions(input) {
			const hashedToken = hashGuestToken(input.guestToken);
			return database.transaction(async (tx) => {
				// 1. Lock the claiming user's profile
				const [profile] = await tx
					.select()
					.from(usersProfile)
					.where(eq(usersProfile.id, input.userId))
					.for('update')
					.limit(1);

				if (!profile) {
					throw new Error('User profile not found');
				}

				// If a specific session ID is targeted, validate ownership and token affinity up front
				if (input.specificSessionId) {
					const [targetedSession] = await tx
						.select()
						.from(challengeSessions)
						.where(eq(challengeSessions.id, input.specificSessionId))
						.limit(1);

					if (!targetedSession) {
						throw new Error('Guest session not found or token mismatch');
					}
					if (targetedSession.userId && targetedSession.userId !== input.userId) {
						throw new Error('Session has already been claimed by another account');
					}
					if (targetedSession.guestToken !== hashedToken) {
						throw new Error('Guest session not found or token mismatch');
					}
					if (targetedSession.userId === input.userId) {
						const alreadyClaimedSessions = await tx
							.select()
							.from(challengeSessions)
							.where(
								and(
									eq(challengeSessions.guestToken, hashedToken),
									eq(challengeSessions.userId, input.userId)
								)
							)
							.orderBy(desc(challengeSessions.createdAt));

						return {
							claimedSessions: alreadyClaimedSessions,
							primarySession: targetedSession,
							profileRating: profile.rating,
							profileRank: profile.rank,
							isProvisional: false,
							alreadyClaimed: true
						};
					}
				}

				// 2. Lock and find all unclaimed guest sessions matching this hashed token
				const unclaimedSessions = await tx
					.select()
					.from(challengeSessions)
					.where(
						and(
							eq(challengeSessions.guestToken, hashedToken),
							isNull(challengeSessions.userId),
							isNull(challengeSessions.claimedAt)
						)
					)
					.orderBy(asc(challengeSessions.createdAt))
					.for('update');

				// If no unclaimed sessions found, check if already claimed by this user
				if (unclaimedSessions.length === 0) {
					const alreadyClaimedSessions = await tx
						.select()
						.from(challengeSessions)
						.where(
							and(
								eq(challengeSessions.guestToken, hashedToken),
								eq(challengeSessions.userId, input.userId)
							)
						)
						.orderBy(desc(challengeSessions.createdAt));

					if (alreadyClaimedSessions.length > 0) {
						const primary = input.specificSessionId
							? (alreadyClaimedSessions.find((s) => s.id === input.specificSessionId) ??
								alreadyClaimedSessions[0]!)
							: alreadyClaimedSessions[0]!;
						return {
							claimedSessions: alreadyClaimedSessions,
							primarySession: primary,
							profileRating: profile.rating,
							profileRank: profile.rank,
							isProvisional: false,
							alreadyClaimed: true
						};
					}

					throw new Error('Guest session not found or token mismatch');
				}

				// 3. Claimed guest sessions are history only:
				// They NEVER establish or mutate Logic Rating or Category Mastery.
				// Session rating/rank on claimed sessions reflect profile state with 0 delta.
				const updatedSessions: ChallengeSession[] = [];
				const sessionIds = unclaimedSessions.map((s) => s.id);

				for (const session of unclaimedSessions) {
					const [updatedSession] = await tx
						.update(challengeSessions)
						.set({
							userId: profile.id,
							claimedAt: new Date(),
							ratingBefore: profile.rating,
							ratingAfter: profile.rating,
							ratingDelta: 0,
							rankBefore: profile.rank,
							rankAfter: profile.rank
						})
						.where(eq(challengeSessions.id, session.id))
						.returning();

					if (updatedSession) {
						updatedSessions.push(updatedSession);
					}
				}

				// 4. Reassign question answers in bulk to user
				if (sessionIds.length > 0) {
					const questionRows = await tx
						.select({ id: sessionQuestions.id })
						.from(sessionQuestions)
						.where(inArray(sessionQuestions.sessionId, sessionIds));

					if (questionRows.length > 0) {
						await tx
							.update(sessionAnswers)
							.set({ userId: profile.id })
							.where(
								inArray(
									sessionAnswers.sessionQuestionId,
									questionRows.map((q) => q.id)
								)
							);
					}
				}

				// 4b. Reassign or demote guest daily challenge attempts
				const guestDailyAttempts = await tx
					.select()
					.from(dailyChallengeAttempts)
					.where(
						and(
							eq(dailyChallengeAttempts.guestTokenHash, hashedToken),
							isNull(dailyChallengeAttempts.userId)
						)
					);

				for (const guestAttempt of guestDailyAttempts) {
					const [existingUserAttempt] = await tx
						.select({ id: dailyChallengeAttempts.id })
						.from(dailyChallengeAttempts)
						.where(
							and(
								eq(dailyChallengeAttempts.dailyChallengeId, guestAttempt.dailyChallengeId),
								eq(dailyChallengeAttempts.userId, profile.id)
							)
						)
						.limit(1);

					if (existingUserAttempt) {
						// Conflict: existing user official attempt wins. Demote guest attempt to non-official.
						await tx
							.update(dailyChallengeAttempts)
							.set({
								userId: profile.id,
								isOfficial: false
							})
							.where(eq(dailyChallengeAttempts.id, guestAttempt.id));
					} else {
						// No conflict: transfer as official attempt
						await tx
							.update(dailyChallengeAttempts)
							.set({
								userId: profile.id,
								isOfficial: true
							})
							.where(eq(dailyChallengeAttempts.id, guestAttempt.id));
					}
				}

				// 4c. Reassign guest duel participant records
				const guestDuelParts = await tx
					.select()
					.from(duelParticipants)
					.where(
						and(eq(duelParticipants.guestTokenHash, hashedToken), isNull(duelParticipants.userId))
					);

				for (const guestPart of guestDuelParts) {
					const [existingUserPart] = await tx
						.select({ id: duelParticipants.id })
						.from(duelParticipants)
						.where(
							and(
								eq(duelParticipants.duelId, guestPart.duelId),
								eq(duelParticipants.userId, profile.id)
							)
						)
						.limit(1);

					if (existingUserPart) {
						// Deterministic deduplication: authenticated attempt wins, delete guest duplicate so it does not remain in standings
						await tx.delete(duelParticipants).where(eq(duelParticipants.id, guestPart.id));
					} else {
						await tx
							.update(duelParticipants)
							.set({ userId: profile.id })
							.where(eq(duelParticipants.id, guestPart.id));
					}
				}

				// 4d. Reassign guest-created duels
				if (sessionIds.length > 0) {
					await tx
						.update(challengeDuels)
						.set({
							creatorUserId: profile.id,
							updatedAt: new Date()
						})
						.where(
							and(
								inArray(challengeDuels.creatorSessionId, sessionIds),
								isNull(challengeDuels.creatorUserId)
							)
						);
				}

				// 5. Profile rating and rank NEVER change from claiming guest sessions
				const primary = input.specificSessionId
					? (updatedSessions.find((s) => s.id === input.specificSessionId) ?? updatedSessions[0]!)
					: updatedSessions[0]!;

				return {
					claimedSessions: updatedSessions,
					primarySession: primary ?? null,
					profileRating: profile.rating,
					profileRank: profile.rank,
					isProvisional: false,
					alreadyClaimed: false
				};
			});
		},

		async claimGuestSession(input) {
			const result = await this.claimAllGuestSessions({
				guestToken: input.guestToken,
				userId: input.userId,
				specificSessionId: input.sessionId
			});
			return {
				session: result.primarySession ?? result.claimedSessions[0]!,
				profileRating: result.profileRating,
				profileRank: result.profileRank,
				alreadyClaimed: result.alreadyClaimed
			};
		},

		async pruneStaleGuestSessions(olderThanDays = 7) {
			const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
			const deleted = await database
				.delete(challengeSessions)
				.where(
					and(
						isNotNull(challengeSessions.guestToken),
						isNull(challengeSessions.userId),
						isNull(challengeSessions.claimedAt),
						lt(challengeSessions.createdAt, cutoff)
					)
				)
				.returning({ id: challengeSessions.id });

			return { deletedCount: deleted.length };
		},

		async abandonSession(sessionId) {
			await database.transaction(async (tx) => {
				const [updated] = await tx
					.update(challengeSessions)
					.set({ status: 'abandoned', completedAt: new Date() })
					.where(eq(challengeSessions.id, sessionId))
					.returning();

				if (updated?.challengeType === 'daily') {
					await tx
						.update(dailyChallengeAttempts)
						.set({ status: 'abandoned', completedAt: new Date() })
						.where(eq(dailyChallengeAttempts.sessionId, sessionId));
				}
			});
		},

		async touchSessionUpdatedAt(sessionId) {
			await database
				.update(challengeSessions)
				.set({ updatedAt: new Date() })
				.where(eq(challengeSessions.id, sessionId));
		}
	};
}
