import type {
	Category,
	ChallengeConfig,
	ChallengeSession,
	NewChallengeSession,
	NewSessionAnswer,
	NewSessionQuestion,
	QuestionRule,
	SessionAnswer,
	SessionCategoryMasteryChange,
	SessionQuestion,
	UserCategoryMastery
} from '$lib/server/db/schema';
import type {
	CompleteSessionAndProfileInput,
	CompleteSessionInput,
	DashboardSessionStats,
	SessionRepository
} from '$lib/server/db/repositories/session-repository';
import { hashGuestToken } from '$lib/server/sessions/guest-token';
import {
	calculateCategoryMasteryUpdate,
	isMasteryEligibleChallengeType,
	MASTERY_RATING_VERSION,
	resolveInitialCategoryMasteryPrior
} from '$lib/server/scoring/mastery';
import type { QuestionType } from '$lib/shared/constants/challenge';

export function createChallengeSession(
	overrides: Partial<ChallengeSession> = {}
): ChallengeSession {
	const now = new Date('2026-01-01T00:00:00.000Z');
	return {
		id: '11111111-1111-4111-8111-111111111111',
		userId: '11111111-1111-4111-8111-111111111111',
		guestToken: null,
		claimedAt: null,
		dailyChallengeId: null,
		challengeType: 'quick',
		status: 'in_progress',
		totalQuestions: 1,
		totalScore: 0,
		accuracy: 0,
		totalTimeSeconds: 0,
		averageTimeSeconds: 0,
		ratingBefore: 0,
		ratingAfter: 0,
		ratingDelta: 0,
		rankBefore: 'Unranked',
		rankAfter: 'Unranked',
		isSuspicious: false,
		suspiciousReason: null,
		createdAt: now,
		updatedAt: now,
		completedAt: null,
		...overrides
	};
}

export function createSessionQuestion(overrides: Partial<SessionQuestion> = {}): SessionQuestion {
	return {
		id: '11111111-1111-4111-8111-111111111111',
		sessionId: '11111111-1111-4111-8111-111111111111',
		questionType: 'number_sequence',
		categoryId: '11111111-1111-4111-8111-111111111111',
		prompt: 'Find next: 1, 2, 3, ?',
		choices: ['4', '5', '6', '7'],
		correctAnswer: '4',
		explanation: 'Add one.',
		difficultyScore: 100,
		timeLimitSeconds: 20,
		metadata: { ruleType: 'arithmetic_sequence' },
		generatedSeed: 'seed',
		orderIndex: 0,
		createdAt: new Date('2026-01-01T00:00:00.000Z'),
		...overrides
	};
}

export function createSessionAnswer(overrides: Partial<SessionAnswer> = {}): SessionAnswer {
	return {
		id: '11111111-1111-4111-8111-111111111111',
		sessionQuestionId: '11111111-1111-4111-8111-111111111111',
		userId: '11111111-1111-4111-8111-111111111111',
		selectedAnswer: '4',
		isCorrect: true,
		timeSpentSeconds: 5,
		scoreEarned: 150,
		createdAt: new Date('2026-01-01T00:00:00.000Z'),
		...overrides
	};
}

export function createQuestionRule(overrides: Partial<QuestionRule> = {}): QuestionRule {
	const now = new Date('2026-01-01T00:00:00.000Z');
	return {
		id: '11111111-1111-4111-8111-111111111111',
		categoryId: '11111111-1111-4111-8111-111111111111',
		ruleType: 'arithmetic_sequence',
		difficultyMin: 100,
		difficultyMax: 200,
		difficultyBand: null,
		timeLimitSeconds: 20,
		config: {},
		isActive: true,
		createdAt: now,
		updatedAt: now,
		...overrides
	};
}

export function createSessionRepositoryFake(
	input: {
		session?: ChallengeSession;
		categories?: Category[];
		rules?: QuestionRule[];
		config?: ChallengeConfig | null;
		questions?: SessionQuestion[];
		answers?: SessionAnswer[];
		userCategoryMasteries?: UserCategoryMastery[];
	} = {}
): SessionRepository & {
	createdSessions: NewChallengeSession[];
	completedSessions: CompleteSessionAndProfileInput[];
} {
	let session = input.session ?? createChallengeSession();
	const questions = [...(input.questions ?? [])];
	const answers = [...(input.answers ?? [])];
	const createdSessions: NewChallengeSession[] = [];
	const completedSessions: CompleteSessionAndProfileInput[] = [];
	const userCategoryMasteries: Map<string, UserCategoryMastery> = new Map();
	for (const m of input.userCategoryMasteries ?? []) {
		userCategoryMasteries.set(`${m.userId}:${m.questionType}`, m);
	}
	const sessionMasteryChanges: SessionCategoryMasteryChange[] = [];

	return {
		createdSessions,
		completedSessions,
		async createSession(newSession) {
			createdSessions.push(newSession);
			session = createChallengeSession(newSession);
			return session;
		},
		async addQuestions(newQuestions: NewSessionQuestion[]) {
			const created = newQuestions.map((question, index) =>
				createSessionQuestion({
					id: `99999999-9999-4999-8999-${String(index).padStart(12, '0')}`,
					...question
				})
			);
			questions.push(...created);
			return created;
		},
		async addAnswer(newAnswer: NewSessionAnswer) {
			if (answers.some((item) => item.sessionQuestionId === newAnswer.sessionQuestionId)) {
				return null;
			}
			const answer = createSessionAnswer(newAnswer);
			answers.push(answer);
			return answer;
		},
		async listActiveCategories() {
			return input.categories ?? [];
		},
		async listActiveQuestionRules() {
			return input.rules ?? [];
		},
		async findActiveConfig() {
			return input.config ?? null;
		},
		async findSessionById(sessionId: string) {
			return session.id === sessionId ? session : null;
		},
		async findOwnedSession(sessionId: string, userId: string) {
			return session.id === sessionId && session.userId === userId ? session : null;
		},
		async findGuestSession(sessionId: string, guestToken: string) {
			return session.id === sessionId &&
				(session.guestToken === guestToken || session.guestToken === hashGuestToken(guestToken))
				? session
				: null;
		},
		async listSessionQuestions(sessionId: string) {
			return questions.filter((question) => question.sessionId === sessionId);
		},
		async listSessionAnswers(_sessionId: string, userId?: string) {
			return userId ? answers.filter((answer) => answer.userId === userId) : answers;
		},
		async findQuestionById(questionId: string) {
			return questions.find((question) => question.id === questionId) ?? null;
		},
		async findAnswerForQuestion(questionId: string, userId?: string) {
			return (
				answers.find(
					(answer) =>
						answer.sessionQuestionId === questionId && (!userId || answer.userId === userId)
				) ?? null
			);
		},
		async listHistory() {
			return {
				items: [],
				total: 0,
				summary: {
					totalCompleted: 0,
					bestScore: 0,
					averageAccuracy: 0,
					totalRatingDelta: null,
					averageTimeSeconds: 0
				},
				filterCounts: {
					all: 0,
					mixed: 0,
					number_sequence: 0,
					symbol_pattern: 0,
					mini_deduction: 0,
					memory_pattern: 0
				}
			};
		},
		async getDashboardStats(): Promise<DashboardSessionStats> {
			return {
				totalCompleted: 0,
				bestScore: 0,
				averageAccuracy: 0,
				averageSolveTimeSeconds: 0,
				totalRatingDelta: 0,
				recentSessions: []
			};
		},
		async markCompleted(input: CompleteSessionInput) {
			session = createChallengeSession({ ...session, ...input, status: 'completed' });
			return session;
		},
		async completeSessionAndUpdateProfile(input: CompleteSessionAndProfileInput) {
			if (session.id === input.sessionId && session.status === 'completed') {
				return session;
			}
			completedSessions.push(input);
			session = createChallengeSession({
				...session,
				...input,
				status: 'completed'
			});

			if (
				isMasteryEligibleChallengeType(session.challengeType) &&
				!input.isSuspicious &&
				!session.claimedAt &&
				input.userId
			) {
				const sQuestions = questions.filter((q) => q.sessionId === session.id);
				const sAnswers = answers.filter((a) => !a.userId || a.userId === input.userId);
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
					const key = `${input.userId}:${qType}`;
					const existing = userCategoryMasteries.get(key);
					const currentRating =
						existing?.rating ?? resolveInitialCategoryMasteryPrior(session.ratingBefore);
					const totalQuestions = existing?.totalQuestions ?? 0;
					const totalSessions = existing?.totalSessions ?? 0;

					const updateResult = calculateCategoryMasteryUpdate({
						currentRating,
						totalQuestions,
						totalSessions,
						questions: qList
					});

					sessionMasteryChanges.push({
						id: `mastery-change-${sessionMasteryChanges.length + 1}`,
						sessionId: session.id,
						userId: input.userId,
						questionType: qType,
						ratingBefore: updateResult.ratingBefore,
						ratingAfter: updateResult.ratingAfter,
						ratingDelta: updateResult.ratingDelta,
						ratedQuestions: updateResult.ratedQuestions,
						correctAnswers: updateResult.correctAnswers,
						createdAt: new Date()
					});

					userCategoryMasteries.set(key, {
						id: existing?.id ?? `mastery-${qType}-${input.userId}`,
						userId: input.userId,
						questionType: qType,
						rating: updateResult.ratingAfter,
						totalQuestions: totalQuestions + updateResult.ratedQuestions,
						correctAnswers: (existing?.correctAnswers ?? 0) + updateResult.correctAnswers,
						totalSessions: totalSessions + 1,
						ratingVersion: MASTERY_RATING_VERSION,
						createdAt: existing?.createdAt ?? new Date(),
						updatedAt: new Date()
					});
				}
			}

			return session;
		},
		async listUserCategoryMastery(userId: string) {
			return Array.from(userCategoryMasteries.values()).filter((m) => m.userId === userId);
		},
		async listSessionCategoryMasteryChanges(sessionId: string) {
			return sessionMasteryChanges.filter((c) => c.sessionId === sessionId);
		},
		async findActiveSession(userId: string) {
			return session.userId === userId && session.status === 'in_progress' ? session : null;
		},
		async findActiveGuestSession(guestToken: string) {
			return session.guestToken === guestToken && session.status === 'in_progress' ? session : null;
		},
		async findLatestGuestSession(guestToken: string) {
			return session.guestToken === guestToken && !session.userId ? session : null;
		},
		async claimAllGuestSessions(input) {
			if (session.guestToken !== input.guestToken) {
				throw new Error('Guest session not found or token mismatch');
			}
			if (input.specificSessionId && session.id !== input.specificSessionId) {
				throw new Error('Guest session not found or token mismatch');
			}
			if (session.claimedAt && session.userId === input.userId) {
				return {
					claimedSessions: [session],
					primarySession: session,
					profileRating: 1200,
					profileRank: 'Bronze Mind',
					isProvisional: false,
					alreadyClaimed: true
				};
			}
			if (session.claimedAt || session.userId) {
				throw new Error('Session has already been claimed');
			}
			session = createChallengeSession({
				...session,
				userId: input.userId,
				claimedAt: new Date(),
				ratingBefore: 0,
				ratingAfter: 0,
				ratingDelta: 0,
				rankBefore: 'Unranked',
				rankAfter: 'Unranked'
			});
			return {
				claimedSessions: [session],
				primarySession: session,
				profileRating: 0,
				profileRank: 'Unranked',
				isProvisional: false,
				alreadyClaimed: false
			};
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
		async pruneStaleGuestSessions() {
			return { deletedCount: 0 };
		},
		async abandonSession(sessionId: string) {
			if (session.id === sessionId) {
				session = createChallengeSession({ ...session, status: 'abandoned' });
			}
		},
		async touchSessionUpdatedAt(sessionId: string) {
			if (session.id === sessionId) {
				session = createChallengeSession({ ...session, updatedAt: new Date() });
			}
		}
	};
}
