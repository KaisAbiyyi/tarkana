import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { createDashboardService } from '$lib/server/dashboard/dashboard-service';
import { createActiveChallengeService } from '$lib/server/sessions/active-challenge-service';
import { loadDailyStatus, STREAK_DEPENDENCY } from '$lib/server/streak/request-daily-status';

export const load: PageServerLoad = async (event) => {
	const user = await event.locals.getUser();
	if (!user) redirect(303, '/auth/login');
	event.depends(STREAK_DEPENDENCY);
	// Not awaited: the card streams in and handles its own loading and error states.
	const daily = loadDailyStatus(event);
	const [stats, activeChallenge] = await Promise.all([
		createDashboardService().getDashboard(event),
		createActiveChallengeService().getActive(event)
	]);

	return {
		stats,
		activeChallenge,
		daily
	};
};
