import type { RequestEvent } from '@sveltejs/kit';
import { enforceRateLimit } from '$lib/server/security/rate-limit';
import { getGuestToken, hashGuestToken } from '$lib/server/sessions/guest-token';

/**
 * Requests per minute for the endpoints a normal game uses.
 *
 * `perPlayer` is one signed-in user's, or one guest's, own quota. `guestIpCeiling` covers all
 * guests behind one address together, sized for a classroom of about 30, and also bounds a client
 * that drops or changes its guest cookie.
 */
export const GAME_RATE_LIMITS = {
	'challenge-start': { perPlayer: 20, guestIpCeiling: 120 },
	'challenge-submit': { perPlayer: 60, guestIpCeiling: 600 },
	'challenge-finish': { perPlayer: 20, guestIpCeiling: 120 },
	'daily-start': { perPlayer: 20, guestIpCeiling: 120 },
	'daily-status': { perPlayer: 60, guestIpCeiling: 300 },
	'daily-calendar': { perPlayer: 60, guestIpCeiling: 300 },
	'duel-accept': { perPlayer: 30, guestIpCeiling: 120 }
} as const;

export type GameAction = keyof typeof GAME_RATE_LIMITS;

const WINDOW_MS = 60 * 1000;

/**
 * Signed-in users are limited by user id. Guests are counted against the shared per-address
 * ceiling; the caller adds the guest's own quota once it knows which guest is asking.
 */
export async function enforceUserOrIpLimit(
	event: RequestEvent,
	action: GameAction
): Promise<{ isGuest: boolean }> {
	const clientIp =
		typeof event.getClientAddress === 'function' ? event.getClientAddress() : '127.0.0.1';
	const user = await event.locals.getUser();
	const limits = GAME_RATE_LIMITS[action];

	await enforceRateLimit(user ? `user:${user.id}:${action}` : `ip:${clientIp}:${action}`, {
		maxRequests: user ? limits.perPlayer : limits.guestIpCeiling,
		windowMs: WINDOW_MS
	});

	return { isGuest: !user };
}

/** One guest's own quota. Takes the token hash, so the raw token never reaches the limiter. */
export async function enforceGuestLimit(action: GameAction, guestTokenHash: string): Promise<void> {
	await enforceRateLimit(`guest:${guestTokenHash}:${action}`, {
		maxRequests: GAME_RATE_LIMITS[action].perPlayer,
		windowMs: WINDOW_MS
	});
}

/**
 * For endpoints that do not act on an existing session: the guest quota follows the guest cookie.
 * A missing or made-up cookie earns nothing extra, because the per-address ceiling is counted first.
 */
export async function enforceGameRateLimit(event: RequestEvent, action: GameAction): Promise<void> {
	const { isGuest } = await enforceUserOrIpLimit(event, action);
	if (!isGuest) return;

	const guestToken = getGuestToken(event);
	if (guestToken) await enforceGuestLimit(action, hashGuestToken(guestToken));
}
