import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { translate } from '$lib/i18n';
import { clearRecoveryGrant, hasRecoveryGrant } from '$lib/server/auth/email-links';
import { logger } from '$lib/server/observability/logger';

export const load: PageServerLoad = async (event) => {
	const user = await event.locals.getUser();
	return { allowed: Boolean(user) && hasRecoveryGrant(event, user!.id) };
};

export const actions = {
	default: async (event) => {
		const t = (key: Parameters<typeof translate>[1]) => translate(event.locals.locale, key);
		const user = await event.locals.getUser();
		if (!user || !hasRecoveryGrant(event, user.id)) return fail(403, { expired: true });

		const password = String((await event.request.formData()).get('password') ?? '');
		if (password.length < 8) {
			return fail(400, {
				passwordError: t(password ? 'validation.passwordLength' : 'validation.passwordRequired')
			});
		}

		const { error } = await event.locals.supabase.auth.updateUser({ password });
		if (error) {
			logger.warn('Password update failed', {
				context: { status: error.status, errorCode: error.code }
			});
			return fail(400, {
				message: t(error.code === 'same_password' ? 'auth.samePassword' : 'auth.requestFailed')
			});
		}

		clearRecoveryGrant(event);
		return { success: true, message: t('auth.passwordUpdated') };
	}
} satisfies Actions;
