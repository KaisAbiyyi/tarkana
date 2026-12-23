import type { RequestHandler } from './$types';
import { jsonError, jsonOk, readJsonBody, requireObjectBody } from '$lib/server/api/response';
import { createDuelService } from '$lib/server/duel/duel-service';
import { enforceGameRateLimit } from '$lib/server/security/guest-rate-limit';
import { badRequest } from '$lib/server/errors';

export const POST: RequestHandler = async (event) => {
	try {
		await enforceGameRateLimit(event, 'duel-accept');

		const input = await readJsonBody(event, (body) => {
			const data = requireObjectBody(body);
			if (!data.publicId || typeof data.publicId !== 'string' || !data.publicId.trim()) {
				throw badRequest('Missing or invalid publicId');
			}
			return {
				publicId: data.publicId.trim()
			};
		});

		const service = createDuelService();
		const result = await service.acceptDuel(event, input.publicId);

		return jsonOk(result);
	} catch (error) {
		return jsonError(error, event.locals.locale);
	}
};
