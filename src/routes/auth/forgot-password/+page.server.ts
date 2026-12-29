import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { translate } from '$lib/i18n';
import { recoveryRedirectUrl } from '$lib/server/auth/email-links';
import { allowEmailRequest } from '$lib/server/auth/email-request-limit';
import { logger } from '$lib/server/observability/logger';

export const actions = {
	default: async (event) => {
		const t = (key: Parameters<typeof translate>[1]) => translate(event.locals.locale, key);
		const form = await event.request.formData();
		const email = String(form.get('email') ?? '').trim();
		const emailError = !email
			? t('validation.emailRequired')
			: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
				? t('validation.emailInvalid')
				: null;

		if (emailError) return fail(400, { email, emailError });

		if (!(await allowEmailRequest(event, 'recovery', email))) {
			return fail(429, { email, message: t('auth.tooManyRequests') });
		}

		const { error } = await event.locals.supabase.auth.resetPasswordForEmail(email, {
			redirectTo: recoveryRedirectUrl(event.url.origin)
		});

		// Supabase only fails for some of these when the account exists, so the visitor
		// always gets the same answer.
		if (error) {
			logger.warn('Password recovery request failed', {
				context: { status: error.status, errorCode: error.code }
			});
		}

		return { success: true, message: t('auth.resetRequested') };
	}
} satisfies Actions;
