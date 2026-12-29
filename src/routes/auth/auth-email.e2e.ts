import { expect, test, type Page } from '@playwright/test';

test('forgot password is reachable from login and validates input', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 800 });
	await page.goto('/auth/login');
	await page.getByRole('link', { name: 'Forgot password?' }).click();
	await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
	await expect(page.getByLabel('Email')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();
});

test('a confirm link waits for a click, then reports a bad token', async ({ page }) => {
	await page.goto('/auth/confirm?token_hash=not-a-real-token&type=recovery');
	const button = page.getByRole('button', { name: 'Continue' });
	await expect(button).toBeVisible();
	await button.click();
	await expect(page.getByRole('alert')).toContainText('invalid, expired, or already used');
	await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
		'href',
		'/auth/forgot-password'
	);
});

test('invalid links and direct visits offer a new link', async ({ page }) => {
	await page.goto('/auth/confirm?error=access_denied&error_code=otp_expired');
	await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
	await page.goto('/auth/reset-password');
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page.locator('input[name="password"]')).toHaveCount(0);
});

// Real emails: run against a local Supabase with confirmations on and the token-hash templates
// from docs/AUTH-EMAIL-SETUP.md. Set MAILPIT_URL to its mail catcher, e.g. http://127.0.0.1:54324.
const mailpit = process.env.MAILPIT_URL;

async function emailedLink(page: Page, to: string, subject: RegExp): Promise<string> {
	let link = '';
	await expect(async () => {
		const found = await (await page.request.get(`${mailpit}/api/v1/search?query=to:${to}`)).json();
		const message = found.messages.find((m: { Subject: string }) => subject.test(m.Subject));
		const body = await (await page.request.get(`${mailpit}/api/v1/message/${message.ID}`)).json();
		link = body.HTML.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&');
	}).toPass();
	return link;
}

test('signup, confirm, recover and sign in with real emails', async ({
	page,
	context,
	browser
}) => {
	test.skip(!mailpit, 'MAILPIT_URL is not set');
	const email = `e2e-${Date.now()}@example.com`;
	const password = 'first-password-1';

	const claim = '3f8a1c2e-1111-4222-8333-944455556666';
	await page.goto(`/auth/register?claimSession=${claim}`);
	await page.getByLabel('Display name').fill('E2E Player');
	await page.getByLabel('Email').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page.getByRole('status')).toContainText('confirmation link');

	const confirm = await emailedLink(page, email, /confirm/i);
	expect(new URL(confirm).searchParams.get('redirect_to')).toContain(`claimSession=${claim}`);
	await page.goto(confirm);
	await page.getByRole('button', { name: 'Confirm email' }).click();
	// No guest cookie here, so there is nothing to claim.
	await page.waitForURL('**/dashboard');

	// A second, independent session, as on another device.
	const other = await (await browser.newContext()).newPage();
	const signIn = async (target: Page, secret: string) => {
		await target.goto('/auth/login');
		await target.getByLabel('Email').fill(email);
		await target.locator('input[name="password"]').fill(secret);
		await target.getByRole('button', { name: 'Log in', exact: true }).click();
		await target.waitForURL('**/dashboard');
	};
	await signIn(other, password);

	await context.clearCookies();
	await page.goto(confirm);
	await page.getByRole('button', { name: 'Confirm email' }).click();
	await expect(page.getByRole('alert')).toBeVisible();

	await page.goto('/auth/forgot-password');
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Send reset link' }).click();
	await expect(page.getByRole('status')).toBeVisible();

	await page.goto(await emailedLink(page, email, /recover|reset/i));
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.locator('input[name="password"]').fill('second-password-2');
	await page.getByRole('button', { name: 'Save password' }).click();
	await expect(page.getByRole('status')).toContainText('updated');

	// The session that reset the password survives; the other one is gone.
	await page.goto('/dashboard');
	await expect(page).toHaveURL(/\/dashboard$/);
	await other.goto('/dashboard');
	await expect(other).toHaveURL(/\/auth\/login/);

	await context.clearCookies();
	await signIn(page, 'second-password-2');
});
