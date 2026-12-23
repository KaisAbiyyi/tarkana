import type { Page } from '@playwright/test';
import { translate, type Locale } from '../lib/i18n';
import { expect, test } from './e2e-test';

const BASE = 'http://127.0.0.1:4173';

/** Plays a quick round as the page's guest and opens its result in the given language. */
async function openResult(page: Page, locale: Locale) {
	await page.context().addCookies([{ name: 'tarkana-locale', value: locale, url: BASE }]);
	const started = await page.request.post('/api/challenge/start', {
		data: { challengeType: 'quick' }
	});
	const { data: round } = await started.json();
	let question = round.currentQuestion;
	for (let index = 0; index < round.totalQuestions; index++) {
		const submitted = await page.request.post('/api/challenge/submit', {
			data: {
				sessionId: round.sessionId,
				sessionQuestionId: question.sessionQuestionId,
				selectedAnswer: question.choices[0],
				timeSpentSeconds: 2
			}
		});
		question = (await submitted.json()).data.nextQuestion;
	}
	await page.request.post('/api/challenge/finish', { data: { sessionId: round.sessionId } });
	await page.goto(`/result/${round.sessionId}`);
	await page.waitForLoadState('networkidle');
}

/** The first request gets a server error, the second never arrives, the third goes through. */
async function failTwice(page: Page) {
	let calls = 0;
	await page.route('**/api/duel/create', (route) => {
		calls++;
		if (calls === 1) return route.fulfill({ status: 500, json: { ok: false } });
		if (calls === 2) return route.abort();
		return route.continue();
	});
}

async function expectRetryToWork(page: Page, label: string, message: string) {
	const button = page.getByRole('button', { name: label });
	for (let attempt = 0; attempt < 2; attempt++) {
		const settled =
			attempt === 0
				? page.waitForResponse('**/api/duel/create')
				: page.waitForEvent('requestfailed');
		await button.click();
		await settled;
		await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
		await expect(button).toBeEnabled();
	}
	await button.click();
	await expect(page).toHaveURL(/\/duel\//, { timeout: 15_000 });
}

test('a failed duel can be retried from the result page', async ({ page }) => {
	await openResult(page, 'id');
	await failTwice(page);
	await expectRetryToWork(
		page,
		translate('id', 'duel.challengeAFriend'),
		translate('id', 'duel.createFailed')
	);
});

for (const locale of ['de', 'ar'] as const) {
	test(`the share dialog reads in ${locale} and retries a failed duel`, async ({
		page
	}, testInfo) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await openResult(page, locale);
		// The button on the result page itself is not translated yet.
		await page.getByRole('button', { name: 'Share Result' }).click();

		const dialog = page.getByRole('dialog');
		await expect(
			dialog.getByRole('button', { name: translate(locale, 'share.closeDialog') })
		).toBeVisible();
		await expect(dialog.getByText(translate(locale, 'duel.promoBody'))).toBeVisible();
		await expect(dialog.getByText(translate(locale, 'share.directShare'))).toBeVisible();
		await expect(dialog.getByRole('textbox').last()).not.toHaveValue(
			/Reasoning Score|Accuracy|Total Time|Logic Rank|beat my score/
		);
		// The dialog itself must fit; the result page behind it has its own layout.
		const panel = dialog.locator('> div');
		expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
		const box = (await panel.boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.width).toBeLessThanOrEqual(320);
		await page.screenshot({ path: testInfo.outputPath(`modal-${locale}.png`) });

		await failTwice(page);
		const message = translate(locale, 'duel.createFailed');
		const button = dialog.getByRole('button', { name: translate(locale, 'duel.createInvite') });
		await button.click();
		await expect(dialog.getByRole('alert')).toHaveText(message);
		await dialog.getByRole('alert').scrollIntoViewIfNeeded();
		await page.screenshot({ path: testInfo.outputPath(`modal-error-${locale}.png`) });
		await expect(button).toBeEnabled();
		const failed = page.waitForEvent('requestfailed');
		await button.click();
		await failed;
		await expect(dialog.getByRole('alert')).toHaveText(message);
		await expect(button).toBeEnabled();
		await button.click();
		await expect(page).toHaveURL(/\/duel\//, { timeout: 15_000 });
	});
}
