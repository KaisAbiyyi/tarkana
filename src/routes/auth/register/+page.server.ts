import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { parseDisplayName } from '$lib/shared/validation/common';
import { translate } from '$lib/i18n';
import { tryClaimGuestSessionOnAuth } from '$lib/server/sessions/auth-guest-claim';
import { getAnalyticsService } from '$lib/server/analytics/analytics-service';
import { getOrSetDistinctId } from '$lib/server/analytics/distinct-id';
import { getGuestToken } from '$lib/server/sessions/guest-token';
import { signupRedirectUrl } from '$lib/server/auth/email-links';
import { allowEmailRequest } from '$lib/server/auth/email-request-limit';
import { logger } from '$lib/server/observability/logger';
import type { User } from '@supabase/supabase-js';

/**
 * With email confirmation on, Supabase answers a repeated signup like a new one: an already
 * confirmed address comes back with no identities, an unconfirmed one as the older account
 * with a freshly sent email.
 */
function isRepeatedSignup(user: User): boolean {
	if (user.identities?.length === 0) return true;
	if (!user.confirmation_sent_at) return false;
	return Date.parse(user.confirmation_sent_at) - Date.parse(user.created_at) > 30_000;
}

export const load: PageServerLoad = async (event) => {
	const user = await event.locals.getUser();
	if (user) redirect(303, '/dashboard');
	return {};
};

export const actions = {
	register: async (event) => {
		const t = (key: Parameters<typeof translate>[1]) => translate(event.locals.locale, key);
		const form = await event.request.formData();
		const displayNameInput = String(form.get('displayName') ?? '');
		const emailInput = String(form.get('email') ?? '');
		const email = emailInput.trim();
		const password = String(form.get('password') ?? '');

		const errors: Record<string, string> = {};

		let displayName = '';
		try {
			displayName = parseDisplayName(displayNameInput);
		} catch {
			errors.displayName = t('validation.displayName');
		}

		const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
		if (!email) {
			errors.email = t('validation.emailRequired');
		} else if (!emailRegex.test(email)) {
			errors.email = t('validation.emailInvalid');
		}

		if (!password) {
			errors.password = t('validation.passwordRequired');
		} else if (password.length < 8) {
			errors.password = t('validation.passwordLength');
		}

		if (Object.keys(errors).length > 0) {
			return fail(400, {
				displayName: displayNameInput,
				email: emailInput,
				errors
			});
		}

		if (!(await allowEmailRequest(event, 'signup', email))) {
			return fail(429, { displayName, email, message: t('auth.tooManyRequests'), errors: {} });
		}

		const claimSession = event.url.searchParams.get('claimSession');
		const { data, error } = await event.locals.supabase.auth.signUp({
			email,
			password,
			options: {
				data: { full_name: displayName, display_name: displayName },
				emailRedirectTo: signupRedirectUrl(event.url.origin, claimSession)
			}
		});

		const confirmationSent = {
			success: true,
			displayName,
			email,
			message: t('auth.confirmEmail')
		};

		if (error) {
			// Both mean the address is taken. Supabase still names it when phone confirmation
			// is off, and the resend delay only applies to an existing address.
			if (
				error.code === 'user_already_exists' ||
				error.code === 'email_exists' ||
				error.code === 'over_email_send_rate_limit'
			) {
				// Also raised when the project-wide email quota is used up and nobody gets mail.
				if (error.code === 'over_email_send_rate_limit') {
					logger.warn('Signup email was rate limited', {
						context: { status: error.status, errorCode: error.code }
					});
				}
				return confirmationSent;
			}
			if (error.code === 'weak_password') {
				const errors = { password: t('validation.passwordLength') };
				return fail(400, { displayName, email, errors });
			}
			return fail(400, { displayName, email, message: t('auth.requestFailed'), errors: {} });
		}

		if (data.user && !isRepeatedSignup(data.user)) {
			try {
				const distinctId = getOrSetDistinctId(event);
				const hasGuestToken = Boolean(getGuestToken(event));
				await getAnalyticsService().identify(distinctId, data.user.id);
				await getAnalyticsService().track({
					distinctId,
					userId: data.user.id,
					event: 'signup_completed',
					properties: {
						user_id: data.user.id,
						has_guest_sessions: hasGuestToken
					}
				});
			} catch {
				/* ignore */
			}
		}

		if (data.session) {
			const claimedId = await tryClaimGuestSessionOnAuth(event, data.session.user, claimSession);
			redirect(303, claimedId ? `/result/${claimedId}` : '/dashboard');
		}

		return confirmationSent;
	},

	google: async (event) => {
		const t = (key: Parameters<typeof translate>[1]) => translate(event.locals.locale, key);
		const { data, error } = await event.locals.supabase.auth.signInWithOAuth({
			provider: 'google',
			options: { redirectTo: `${event.url.origin}/auth/callback` }
		});

		if (error || !data.url)
			return fail(400, {
				message: t('auth.googleFailed'),
				googleError: true,
				displayName: '',
				email: '',
				errors: {} as Record<string, string>
			});
		redirect(303, data.url);
	}
} satisfies Actions;
