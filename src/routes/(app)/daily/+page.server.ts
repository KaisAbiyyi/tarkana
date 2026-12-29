import type { PageServerLoad } from './$types';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { createSessionRepository } from '$lib/server/db/repositories/session-repository';

/** The session of an attempt whose answers are all saved, so it only needs finishing. */
async function findUnfinishedSessionId(sessionId: string): Promise<string | null> {
	const sessions = createSessionRepository();
	const [questions, answers] = await Promise.all([
		sessions.listSessionQuestions(sessionId),
		sessions.listSessionAnswers(sessionId)
	]);
	return questions.length > 0 && answers.length === questions.length ? sessionId : null;
}

export const load: PageServerLoad = async (event) => {
	const user = await event.locals.getUser();
	try {
		const dailyStatus = await createDailyChallengeService().getStatus(event);
		const { attemptStatus, activeSessionId } = dailyStatus;
		return {
			dailyStatus,
			unfinishedSessionId:
				attemptStatus === 'in_progress' && activeSessionId
					? await findUnfinishedSessionId(activeSessionId)
					: null,
			isGuest: !user
		};
	} catch {
		return {
			dailyStatus: {
				date: new Date().toISOString().slice(0, 10),
				secondsUntilReset: 86400,
				totalQuestions: 10,
				attemptStatus: 'not_started' as const,
				activeSessionId: null,
				isOfficial: true,
				completedAttempt: null
			},
			unfinishedSessionId: null,
			isGuest: !user
		};
	}
};
