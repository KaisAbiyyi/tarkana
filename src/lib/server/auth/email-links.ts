import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { loadDatabaseUrl } from '$lib/server/config/env';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** OTP types an emailed token-hash link may carry. */
export const EMAIL_LINK_TYPES = ['email', 'signup', 'recovery'] as const;
export type EmailLinkType = (typeof EMAIL_LINK_TYPES)[number];

export function isEmailLinkType(value: unknown): value is EmailLinkType {
	return EMAIL_LINK_TYPES.includes(value as EmailLinkType);
}

export function parseClaimSession(value: unknown): string | null {
	return typeof value === 'string' && UUID.test(value) ? value : null;
}

/**
 * Reads the guest session to claim from a confirmation link. Token-hash templates pass the
 * signup `emailRedirectTo` along as `redirect_to`; it is only read, never redirected to, and
 * ignored unless it points at this origin.
 */
export function claimSessionFromLink(url: URL): string | null {
	const direct = parseClaimSession(url.searchParams.get('claimSession'));
	if (direct) return direct;

	const carried = url.searchParams.get('redirect_to');
	if (!carried) return null;
	try {
		const target = new URL(carried);
		if (target.origin !== url.origin) return null;
		return parseClaimSession(target.searchParams.get('claimSession'));
	} catch {
		return null;
	}
}

export function signupRedirectUrl(origin: string, claimSession: unknown): string {
	const claim = parseClaimSession(claimSession);
	return `${origin}/auth/confirm${claim ? `?claimSession=${claim}` : ''}`;
}

export function recoveryRedirectUrl(origin: string): string {
	return `${origin}/auth/confirm?flow=recovery`;
}

// Proof that this browser just followed a verified recovery link. An ordinary signed-in
// session must not be enough to set a new password here.
export const RECOVERY_COOKIE = 'tarkana_recovery';
const RECOVERY_TTL_SECONDS = 15 * 60;

function sign(payload: string): string {
	// Keyed by a server-only secret that every deployment already has.
	return createHmac('sha256', `recovery:${loadDatabaseUrl()}`).update(payload).digest('hex');
}

export function grantRecovery(event: RequestEvent, userId: string, now = Date.now()): void {
	const payload = `${userId}.${now + RECOVERY_TTL_SECONDS * 1000}`;
	event.cookies.set(RECOVERY_COOKIE, `${payload}.${sign(payload)}`, {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure: event.url.protocol === 'https:',
		maxAge: RECOVERY_TTL_SECONDS
	});
}

export function hasRecoveryGrant(event: RequestEvent, userId: string, now = Date.now()): boolean {
	const [owner, expires, signature, ...rest] = (event.cookies.get(RECOVERY_COOKIE) ?? '').split(
		'.'
	);
	if (!signature || rest.length || owner !== userId || !(Number(expires) > now)) return false;
	const expected = Buffer.from(sign(`${owner}.${expires}`));
	const actual = Buffer.from(signature);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function clearRecoveryGrant(event: RequestEvent): void {
	event.cookies.delete(RECOVERY_COOKIE, { path: '/auth' });
}
