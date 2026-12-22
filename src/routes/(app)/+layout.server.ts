import type { LayoutServerLoad } from './$types';
import { getOptionalProfile } from '$lib/server/auth/guards';
import { loadDailyStatus, STREAK_DEPENDENCY } from '$lib/server/streak/request-daily-status';
import type { ProfileSummary } from '$lib/shared/types/auth';
import type { HeaderStreak } from '$lib/shared/types/streak';

export const load: LayoutServerLoad = async (event) => {
	event.depends(STREAK_DEPENDENCY);
	const profile = await getOptionalProfile(event);
	// Optional in the type: pages receive it through layout data but never need it.
	const data: { profile: ProfileSummary | null; headerStreak?: Promise<HeaderStreak | null> } = {
		profile
	};
	// Not awaited: streamed so the page never waits on streak data.
	data.headerStreak = loadDailyStatus(event).then(
		(status) => status && { streak: status.streak, secondsUntilReset: status.secondsUntilReset }
	);
	return data;
};
