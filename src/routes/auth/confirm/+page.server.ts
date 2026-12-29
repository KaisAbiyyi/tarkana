import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import type { User } from '@supabase/supabase-js';
import type { Actions, PageServerLoad } from './$types';
import {
	claimSessionFromLink,
	grantRecovery,
	isEmailLinkType,
	parseClaimSession
} from '$lib/server/auth/email-links';
import { tryClaimGuestSessionOnAuth } from '$lib/server/sessions/auth-guest-claim';
import { logger } from '$lib/server/observability/logger';

type Flow = 'signup' | 'recovery';

async function finish(
	event: RequestEvent,
	user: User,
	flow: Flow,
	claimSession: string | null
): Promise<never> {
	if (flow === 'recovery') {
		grantRecovery(event, user.id);
		redirect(303, '/auth/reset-password');
	}
	const claimedId = await tryClaimGuestSessionOnAuth(event, user, claimSession);
	redirect(303, claimedId ? `/result/${claimedId}` : '/dashboard');
}

function logFailure(method: 'otp' | 'pkce', error: { status?: number; code?: string } | null) {
	// Status and code only: never the token, the code or the address.
	logger.warn('Email link verification failed', {
		context: { method, status: error?.status, errorCode: error?.code }
	});
}

/**
 * A GET never consumes a token hash, because mail scanners prefetch links. A PKCE `code` is
 * safe to exchange here: it only works in the browser holding the matching verifier cookie.
 */
export const load: PageServerLoad = async (event) => {
	const params = event.url.searchParams;
	const type = params.get('type');
	const flow: Flow =
		type === 'recovery' || params.get('flow') === 'recovery' ? 'recovery' : 'signup';
	const claimSession = claimSessionFromLink(event.url);
	const invalid = { status: 'invalid' as const, flow };

	if (params.has('error') || params.has('error_code')) return invalid;

	const tokenHash = params.get('token_hash');
	if (tokenHash !== null) {
		if (!tokenHash || !isEmailLinkType(type)) return invalid;
		return { status: 'ready' as const, flow, tokenHash, type, claimSession };
	}

	const code = params.get('code');
	if (!code) return invalid;

	const { data, error } = await event.locals.supabase.auth.exchangeCodeForSession(code);
	if (error || !data.user) {
		logFailure('pkce', error);
		return invalid;
	}

	// The library records which request created the verifier; the query string is not trusted.
	const { redirectType } = data as { redirectType?: string | null };
	return finish(
		event,
		data.user,
		redirectType === 'recovery' ? 'recovery' : 'signup',
		claimSession
	);
};

export const actions = {
	verify: async (event) => {
		const form = await event.request.formData();
		const tokenHash = String(form.get('token_hash') ?? '');
		const type = String(form.get('type') ?? '');
		const flow: Flow = type === 'recovery' ? 'recovery' : 'signup';

		if (!tokenHash || !isEmailLinkType(type)) return fail(400, { invalid: true, flow });

		const { data, error } = await event.locals.supabase.auth.verifyOtp({
			token_hash: tokenHash,
			type
		});

		if (error || !data.user) {
			logFailure('otp', error);
			return fail(400, { invalid: true, flow });
		}

		return finish(event, data.user, flow, parseClaimSession(form.get('claimSession')));
	}
} satisfies Actions;
