import type { RequestHandler } from './$types';
import { jsonError, jsonOk } from '$lib/server/api/response';
import { getOptionalProfile } from '$lib/server/auth/guards';
import {
	createDailyCalendarService,
	parseCalendarMonth
} from '$lib/server/calendar/daily-calendar-service';
import { getUtcDateString } from '$lib/server/challenge/daily-challenge';
import { createDailyRepository } from '$lib/server/db/repositories/daily-repository';
import { enforceGameRateLimit } from '$lib/server/security/guest-rate-limit';
import { getGuestToken, hashGuestToken } from '$lib/server/sessions/guest-token';

export const GET: RequestHandler = async (event) => {
	try {
		await enforceGameRateLimit(event, 'daily-calendar');

		const today = getUtcDateString();
		const month = parseCalendarMonth(event.url.searchParams.get('month'), today);

		// Identity comes from the session or the guest cookie only, as for the streak.
		const profile = await getOptionalProfile(event);
		const guestToken = profile ? null : getGuestToken(event);
		const identity = profile
			? { userId: profile.id }
			: guestToken
				? { guestTokenHash: hashGuestToken(guestToken) }
				: null;

		const calendar = await createDailyCalendarService(createDailyRepository()).getMonth(
			identity,
			today,
			month
		);
		event.setHeaders({ 'cache-control': 'private, no-store' });
		return jsonOk(calendar);
	} catch (error) {
		return jsonError(error, event.locals.locale);
	}
};
