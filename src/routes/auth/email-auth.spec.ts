import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('$lib/server/config/env', () => ({ loadDatabaseUrl: () => 'postgres://test-secret' }));
vi.mock('$lib/server/db', () => ({
	getDb: () => {
		throw new Error('no database in unit tests');
	}
}));
const claim = vi.fn();
vi.mock('$lib/server/sessions/auth-guest-claim', () => ({
	tryClaimGuestSessionOnAuth: (...args: unknown[]) => claim(...args)
}));
const track = vi.fn();
const warn = vi.fn();
vi.mock('$lib/server/observability/logger', () => ({
	logger: { warn: (...args: unknown[]) => warn(...args), error: vi.fn(), info: vi.fn() }
}));
vi.mock('$lib/server/analytics/analytics-service', () => ({
	getAnalyticsService: () => ({ identify: vi.fn(), track })
}));
vi.mock('$lib/server/analytics/distinct-id', () => ({ getOrSetDistinctId: () => 'distinct' }));

import { resetRateLimitStore } from '$lib/server/security/rate-limit';
import {
	claimSessionFromLink,
	grantRecovery,
	hasRecoveryGrant,
	RECOVERY_COOKIE,
	signupRedirectUrl
} from '$lib/server/auth/email-links';
import { actions as confirmActions, load as confirmLoad } from './confirm/+page.server';
import { actions as forgotActions } from './forgot-password/+page.server';
import { actions as resetActions, load as resetLoad } from './reset-password/+page.server';
import { actions as registerActions } from './register/+page.server';

const ORIGIN = 'https://tarkana.test';
const CLAIM = '3f8a1c2e-1111-4222-8333-944455556666';
const USER = { id: 'user-1', identities: [{}], created_at: '2026-12-29T00:00:00Z' };

const auth = {
	verifyOtp: vi.fn(),
	exchangeCodeForSession: vi.fn(),
	resetPasswordForEmail: vi.fn(),
	updateUser: vi.fn(),
	signOut: vi.fn(),
	signUp: vi.fn()
};

function makeEvent(
	path: string,
	{ form, user = null, ip = '10.0.0.1' }: MakeOptions = {},
	jar = new Map<string, string>()
) {
	const body = form ? new URLSearchParams(form) : undefined;
	return {
		url: new URL(path, ORIGIN),
		request: new Request(new URL(path, ORIGIN), body ? { method: 'POST', body } : undefined),
		getClientAddress: () => ip,
		cookies: {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => void jar.set(name, value),
			delete: (name: string) => void jar.delete(name)
		},
		locals: { locale: 'en', supabase: { auth }, getUser: async () => user }
	} as unknown as RequestEvent<Record<string, never>, never>;
}
type MakeOptions = { form?: Record<string, string>; user?: { id: string } | null; ip?: string };

/** Returns what an action or load produced, including a thrown redirect. */
async function run(fn: unknown, event: unknown): Promise<any> {
	try {
		return await (fn as (e: unknown) => unknown)(event);
	} catch (thrown) {
		return thrown;
	}
}

beforeEach(() => {
	vi.resetAllMocks();
	resetRateLimitStore();
});

describe('confirm link', () => {
	it('does not consume a token hash on GET', async () => {
		const result = await run(confirmLoad, makeEvent('/auth/confirm?token_hash=abc&type=recovery'));
		expect(result).toMatchObject({ status: 'ready', flow: 'recovery', tokenHash: 'abc' });
		expect(auth.verifyOtp).not.toHaveBeenCalled();
	});

	it.each([
		'/auth/confirm?token_hash=abc&type=magiclink',
		'/auth/confirm?token_hash=&type=email',
		'/auth/confirm?error=access_denied&error_code=otp_expired',
		'/auth/confirm'
	])('shows %s as invalid', async (path) => {
		expect(await run(confirmLoad, makeEvent(path))).toMatchObject({ status: 'invalid' });
	});

	it('rejects a disallowed type on POST without calling Supabase', async () => {
		const event = makeEvent('/auth/confirm', {
			form: { token_hash: 'abc', type: 'email_change' }
		});
		expect(await run(confirmActions.verify, event)).toMatchObject({ status: 400 });
		expect(auth.verifyOtp).not.toHaveBeenCalled();
	});

	it('confirms a signup and claims the guest session', async () => {
		auth.verifyOtp.mockResolvedValue({ data: { user: USER }, error: null });
		claim.mockResolvedValue(CLAIM);
		const event = makeEvent('/auth/confirm', {
			form: { token_hash: 'abc', type: 'email', claimSession: CLAIM }
		});
		expect(await run(confirmActions.verify, event)).toMatchObject({
			status: 303,
			location: `/result/${CLAIM}`
		});
		expect(claim).toHaveBeenCalledWith(event, USER, CLAIM);
	});

	it('grants a password change after a recovery link', async () => {
		auth.verifyOtp.mockResolvedValue({ data: { user: USER }, error: null });
		const jar = new Map<string, string>();
		const event = makeEvent('/auth/confirm', { form: { token_hash: 'a', type: 'recovery' } }, jar);
		expect(await run(confirmActions.verify, event)).toMatchObject({
			location: '/auth/reset-password'
		});
		expect(hasRecoveryGrant(event, USER.id)).toBe(true);
	});

	it('reports an expired or reused token', async () => {
		auth.verifyOtp.mockResolvedValue({
			data: { user: null },
			error: { status: 403, code: 'otp_expired' }
		});
		const jar = new Map<string, string>();
		const event = makeEvent('/auth/confirm', { form: { token_hash: 'a', type: 'recovery' } }, jar);
		expect(await run(confirmActions.verify, event)).toMatchObject({
			status: 400,
			data: { invalid: true, flow: 'recovery' }
		});
		expect(jar.size).toBe(0);
	});

	it('treats a PKCE code as recovery only when the library says so', async () => {
		auth.exchangeCodeForSession.mockResolvedValue({ data: { user: USER }, error: null });
		const jar = new Map<string, string>();
		const spoofed = makeEvent('/auth/confirm?flow=recovery&code=c', {}, jar);
		expect(await run(confirmLoad, spoofed)).toMatchObject({ location: '/dashboard' });
		expect(jar.size).toBe(0);

		auth.exchangeCodeForSession.mockResolvedValue({
			data: { user: USER, redirectType: 'recovery' },
			error: null
		});
		const real = makeEvent('/auth/confirm?code=c');
		expect(await run(confirmLoad, real)).toMatchObject({ location: '/auth/reset-password' });
	});

	it('shows a failed PKCE exchange as invalid', async () => {
		auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: {} });
		const event = makeEvent('/auth/confirm?flow=recovery&code=used');
		expect(await run(confirmLoad, event)).toEqual({ status: 'invalid', flow: 'recovery' });
	});
});

describe('unsafe redirects', () => {
	const read = (carried: string) =>
		claimSessionFromLink(
			new URL(`${ORIGIN}/auth/confirm?redirect_to=${encodeURIComponent(carried)}`)
		);

	it('reads a claim id only from an own-origin URL and only as a UUID', () => {
		expect(read(`${ORIGIN}/auth/confirm?claimSession=${CLAIM}`)).toBe(CLAIM);
		expect(read(`https://evil.example/?claimSession=${CLAIM}`)).toBeNull();
		expect(read(`${ORIGIN}/auth/confirm?claimSession=//evil.example`)).toBeNull();
		expect(read('not a url')).toBeNull();
		expect(signupRedirectUrl(ORIGIN, '../../x')).toBe(`${ORIGIN}/auth/confirm`);
	});

	it('never follows a next or redirect_to parameter', async () => {
		auth.verifyOtp.mockResolvedValue({ data: { user: USER }, error: null });
		claim.mockResolvedValue(null);
		const event = makeEvent('/auth/confirm?redirect_to=https://evil.example&next=//evil', {
			form: { token_hash: 'a', type: 'signup' }
		});
		expect(await run(confirmActions.verify, event)).toMatchObject({ location: '/dashboard' });
	});
});

describe('forgot password', () => {
	const request = (email: string, ip?: string) =>
		run(forgotActions.default, makeEvent('/auth/forgot-password', { form: { email }, ip }));

	it('answers the same whether or not Supabase reports an error', async () => {
		auth.resetPasswordForEmail.mockResolvedValueOnce({ error: null });
		const known = await request('a@example.com');
		auth.resetPasswordForEmail.mockResolvedValueOnce({ error: { status: 500 } });
		const unknown = await request('b@example.com');
		expect(unknown).toEqual(known);
		expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@example.com', {
			redirectTo: `${ORIGIN}/auth/confirm?flow=recovery`
		});
	});

	it('limits repeated requests for one address across IPs', async () => {
		auth.resetPasswordForEmail.mockResolvedValue({ error: null });
		for (let i = 0; i < 3; i++) await request('c@example.com', `10.0.1.${i}`);
		expect(await request('C@example.com', '10.0.1.9')).toMatchObject({ status: 429 });
		expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(3);
	});

	it('validates the address first', async () => {
		expect(await request('nope')).toMatchObject({ status: 400 });
		expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
	});
});

describe('reset password', () => {
	const event = (password: string, jar: Map<string, string>) =>
		makeEvent('/auth/reset-password', { form: { password }, user: USER }, jar);
	const granted = () => {
		const jar = new Map<string, string>();
		grantRecovery(makeEvent('/auth/confirm', {}, jar), USER.id);
		return jar;
	};

	it('refuses an ordinary signed-in session and a forged or expired grant', async () => {
		const forged = new Map([[RECOVERY_COOKIE, `${USER.id}.${Date.now() + 60_000}.deadbeef`]]);
		for (const jar of [new Map<string, string>(), forged]) {
			expect(await run(resetLoad, event('', jar))).toEqual({ allowed: false });
			expect(await run(resetActions.default, event('longenough', jar))).toMatchObject({
				status: 403
			});
		}
		const stale = new Map<string, string>();
		grantRecovery(makeEvent('/', {}, stale), USER.id, Date.now() - 60 * 60 * 1000);
		expect(await run(resetLoad, event('', stale))).toEqual({ allowed: false });
		expect(auth.updateUser).not.toHaveBeenCalled();
	});

	it('requires 8 characters', async () => {
		expect(await run(resetActions.default, event('1234567', granted()))).toMatchObject({
			status: 400
		});
		expect(auth.updateUser).not.toHaveBeenCalled();
	});

	it('updates the password once', async () => {
		auth.updateUser.mockResolvedValue({ error: null });
		auth.signOut.mockResolvedValue({ error: null });
		const jar = granted();
		expect(await run(resetActions.default, event('12345678', jar))).toMatchObject({
			success: true
		});
		expect(await run(resetActions.default, event('12345678', jar))).toMatchObject({ status: 403 });
		expect(auth.updateUser).toHaveBeenCalledTimes(1);
		expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'others' });
	});

	it('says so when other sessions could not be signed out', async () => {
		auth.updateUser.mockResolvedValue({ error: null });
		auth.signOut.mockResolvedValue({
			error: { status: 500, code: 'unexpected_failure', message: 'secret detail' }
		});
		const result = await run(resetActions.default, event('12345678', granted()));
		expect(result).toMatchObject({ success: true, othersStillSignedIn: true });
		expect(warn).toHaveBeenCalledWith(expect.any(String), {
			context: { status: 500, errorCode: 'unexpected_failure' }
		});
	});

	it('keeps every session when the password was not changed', async () => {
		auth.updateUser.mockResolvedValue({ error: { status: 422, code: 'same_password' } });
		await run(resetActions.default, event('12345678', granted()));
		expect(auth.signOut).not.toHaveBeenCalled();
	});
});

describe('register', () => {
	const register = () =>
		run(
			registerActions.register,
			makeEvent(`/auth/register?claimSession=${CLAIM}`, {
				form: { displayName: 'Budi', email: 'a@example.com', password: '12345678' }
			})
		);
	const signedUp = (user: object) =>
		auth.signUp.mockResolvedValueOnce({ data: { user, session: null }, error: null });

	it('gives new, confirmed, unconfirmed and resend-limited signups one response', async () => {
		signedUp({ ...USER, confirmation_sent_at: '2026-12-29T00:00:01Z' });
		const fresh = await register();
		expect(track).toHaveBeenCalledTimes(1);

		signedUp({ ...USER, identities: [] });
		const confirmed = await register();
		signedUp({ ...USER, confirmation_sent_at: '2026-12-29T01:00:00Z' });
		const unconfirmed = await register();
		auth.signUp.mockResolvedValueOnce({
			data: { user: null, session: null },
			error: { status: 429, code: 'over_email_send_rate_limit', message: '' }
		});
		const limited = await register();
		auth.signUp.mockResolvedValueOnce({
			data: { user: null, session: null },
			error: { status: 422, code: 'user_already_exists', message: 'User already registered' }
		});
		const named = await register();

		expect([confirmed, unconfirmed, limited, named]).toEqual([fresh, fresh, fresh, fresh]);
		expect(track).toHaveBeenCalledTimes(1);
		const signupWarnings = warn.mock.calls.filter(([text]) => text.startsWith('Signup'));
		expect(signupWarnings).toEqual([
			[
				'Signup email was rate limited',
				{ context: { status: 429, errorCode: 'over_email_send_rate_limit' } }
			]
		]);
		expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(
			`${ORIGIN}/auth/confirm?claimSession=${CLAIM}`
		);
	});
});
