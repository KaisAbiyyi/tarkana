/**
 * One-shot hint that `/daily` or a duel invitation just started a session, so `/challenge` can open
 * it without the unfinished-session dialog. Kept in memory on purpose: a reload, a new tab or a history entry
 * cannot carry it, unlike `page.state` or storage. Write it only in the browser, never during SSR.
 */
let freshSessionId: string | null = null;

export function markFreshDailyStart(sessionId: string): void {
	freshSessionId = sessionId;
}

export function clearFreshDailyStart(): void {
	freshSessionId = null;
}

/** Consumes the hint. True only for the marked session while it is still on its first question. */
export function takeFreshDailyStart(active: {
	sessionId?: string;
	currentQuestion?: { orderIndex: number } | null;
}): boolean {
	const marked = freshSessionId;
	clearFreshDailyStart();
	return marked !== null && active.sessionId === marked && active.currentQuestion?.orderIndex === 0;
}
