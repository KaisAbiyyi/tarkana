import type { RequestEvent } from '@sveltejs/kit';
import { checkRateLimit } from '$lib/server/security/rate-limit';

/** Endpoints that make Supabase send an email. The per-IP quota leaves room for a classroom. */
export const EMAIL_REQUEST_LIMITS = {
	signup: { perIp: 40, perAddress: 5, windowMs: 10 * 60 * 1000 },
	recovery: { perIp: 30, perAddress: 3, windowMs: 15 * 60 * 1000 }
} as const;

/**
 * Counts every address the same way, registered or not, so a refusal reveals nothing about
 * whether an account exists.
 */
export async function allowEmailRequest(
	event: RequestEvent,
	action: keyof typeof EMAIL_REQUEST_LIMITS,
	email: string
): Promise<boolean> {
	const { perIp, perAddress, windowMs } = EMAIL_REQUEST_LIMITS[action];
	const ip = typeof event.getClientAddress === 'function' ? event.getClientAddress() : '127.0.0.1';

	const byIp = await checkRateLimit(`${action}-email-ip:${ip}`, { maxRequests: perIp, windowMs });
	if (!byIp.allowed) return false;

	const byAddress = await checkRateLimit(`${action}-email-address:${email.toLowerCase()}`, {
		maxRequests: perAddress,
		windowMs
	});
	return byAddress.allowed;
}
