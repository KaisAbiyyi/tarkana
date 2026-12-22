import { getContext, setContext } from 'svelte';
import type { DailyStreakDto } from '$lib/shared/types/streak';

const STREAK_PUBLISHER = Symbol('tarkana-streak-publisher');

/** Lets a page that loaded a newer streak update the header without another query. */
export type StreakPublisher = (streak: DailyStreakDto) => void;

export function setStreakPublisher(publish: StreakPublisher): void {
	setContext(STREAK_PUBLISHER, publish);
}

export function getStreakPublisher(): StreakPublisher {
	return getContext<StreakPublisher | undefined>(STREAK_PUBLISHER) ?? (() => {});
}
