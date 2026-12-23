import type { RequestHandler } from './$types';
import { jsonError, jsonOk } from '$lib/server/api/response';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { enforceGameRateLimit } from '$lib/server/security/guest-rate-limit';

export const GET: RequestHandler = async (event) => {
	try {
		await enforceGameRateLimit(event, 'daily-status');

		const status = await createDailyChallengeService().getStatus(event);
		return jsonOk(status);
	} catch (error) {
		return jsonError(error, event.locals.locale);
	}
};
