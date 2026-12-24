import type { RequestHandler } from './$types';
import { jsonError, jsonOk, readJsonBody, requireObjectBody } from '$lib/server/api/response';
import { createShareService } from '$lib/server/share/share-service';
import { enforceRateLimit } from '$lib/server/security/rate-limit';
import { requireUuid } from '$lib/shared/validation/common';

export const POST: RequestHandler = async (event) => {
	try {
		const clientIp =
			typeof event.getClientAddress === 'function' ? event.getClientAddress() : '127.0.0.1';
		const user = await event.locals.getUser();
		const rateLimitKey = user ? `user:${user.id}:share-daily` : `ip:${clientIp}:share-daily`;
		await enforceRateLimit(rateLimitKey, { maxRequests: 30, windowMs: 60 * 1000 });

		const input = await readJsonBody(event, (body) => ({
			sessionId: requireUuid(requireObjectBody(body).sessionId, 'sessionId')
		}));

		return jsonOk({ daily: await createShareService().getDailyShare(event, input) });
	} catch (error) {
		return jsonError(error, event.locals.locale);
	}
};
