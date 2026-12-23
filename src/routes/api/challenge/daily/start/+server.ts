import type { RequestHandler } from './$types';
import { jsonError, jsonOk } from '$lib/server/api/response';
import { createDailyChallengeService } from '$lib/server/challenge/daily-challenge-service';
import { enforceGameRateLimit } from '$lib/server/security/guest-rate-limit';

export const POST: RequestHandler = async (event) => {
	try {
		await enforceGameRateLimit(event, 'daily-start');

		const result = await createDailyChallengeService().start(event);
		return jsonOk(result);
	} catch (error) {
		return jsonError(error, event.locals.locale);
	}
};
