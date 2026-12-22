import type { RequestEvent } from '@sveltejs/kit';
import {
	createDailyChallengeService,
	type DailyChallengeService,
	type DailyStatusResult
} from '$lib/server/challenge/daily-challenge-service';
import { logger } from '$lib/server/observability/logger';

/** `depends()` key shared by every load that shows streak data. */
export const STREAK_DEPENDENCY = 'tarkana:streak';

const pendingByRequest = new WeakMap<App.Locals, Promise<DailyStatusResult | null>>();

/**
 * Today's daily status, computed once per request so the header and the dashboard
 * card share the same queries. Resolves to null instead of rejecting: streak UI
 * must never take a page down.
 */
export function loadDailyStatus(
	event: RequestEvent,
	createService: () => DailyChallengeService = createDailyChallengeService
): Promise<DailyStatusResult | null> {
	let pending = pendingByRequest.get(event.locals);
	if (!pending) {
		pending = (async () => createService().getStatus(event))().catch((error: unknown) => {
			logger.error('daily_status.load_failed', error, { requestId: event.locals.requestId });
			return null;
		});
		pendingByRequest.set(event.locals, pending);
	}
	return pending;
}
