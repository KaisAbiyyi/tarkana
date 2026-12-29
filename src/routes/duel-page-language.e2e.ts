import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { translate, type Locale, type MessageKey } from '../lib/i18n';
import { expect, test } from './e2e-test';

const BASE = 'http://127.0.0.1:4173';
const NARROW = { width: 320, height: 720 };

function localeState(locale: Locale) {
	return {
		origins: [],
		cookies: [
			{
				name: 'tarkana-locale',
				value: locale,
				domain: '127.0.0.1',
				path: '/',
				expires: -1,
				httpOnly: true,
				secure: false,
				sameSite: 'Lax' as const
			}
		]
	};
}

/** Plays a quick round through the API and turns it into a duel. */
async function createDuel(host: APIRequestContext) {
	const started = await host.post('/api/challenge/start', { data: { challengeType: 'quick' } });
	const { data: round } = await started.json();
	let question = round.currentQuestion;
	for (let index = 0; index < round.totalQuestions; index++) {
		const submitted = await host.post('/api/challenge/submit', {
			data: {
				sessionId: round.sessionId,
				sessionQuestionId: question.sessionQuestionId,
				selectedAnswer: question.choices[0],
				timeSpentSeconds: 2
			}
		});
		question = (await submitted.json()).data.nextQuestion;
	}
	await host.post('/api/challenge/finish', { data: { sessionId: round.sessionId } });
	const created = await host.post('/api/duel/create', { data: { sessionId: round.sessionId } });
	const { data: duel } = await created.json();
	return duel.publicId as string;
}

async function expectFits(page: Page, testInfo: TestInfo, name: string) {
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
		`${name} must not scroll sideways`
	).toBeLessThanOrEqual(NARROW.width);
	await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

/** No English sentence of the page may remain once another language is chosen. */
async function expectNoEnglish(page: Page, locale: Locale, keys: MessageKey[]) {
	const text = (await page.locator('main').innerText()).toLowerCase();
	for (const key of keys) {
		const english = translate('en', key).toLowerCase();
		if (translate(locale, key).toLowerCase() !== english) expect(text).not.toContain(english);
	}
}

for (const locale of ['id', 'de', 'ar'] as const) {
	test(`the duel page reads in ${locale} from invitation to comparison`, async ({
		playwright,
		browser,
		page,
		context
	}, testInfo) => {
		test.setTimeout(90_000);
		const t = (key: MessageKey, params?: Record<string, string | number>) =>
			translate(locale, key, params);
		const host = await playwright.request.newContext({
			baseURL: BASE,
			storageState: localeState(locale)
		});

		try {
			const publicId = await createDuel(host);

			// The creator's share view, including the revoke confirmation.
			const creatorContext = await browser.newContext({
				storageState: await host.storageState(),
				viewport: NARROW
			});
			const creatorPage = await creatorContext.newPage();
			await creatorPage.goto(`${BASE}/duel/${publicId}`);
			await creatorPage.waitForLoadState('networkidle');
			await expect(creatorPage.getByRole('heading', { level: 1 })).toHaveText(
				t('duelPage.shareReady')
			);
			await expect(creatorPage.getByLabel(t('duelPage.inviteUrlLabel'))).toBeVisible();
			let confirmText = '';
			creatorPage.once('dialog', (dialog) => {
				confirmText = dialog.message();
				void dialog.dismiss();
			});
			await creatorPage.getByRole('button', { name: t('duelPage.revokeInvitation') }).click();
			expect(confirmText).toBe(t('duelPage.revokeConfirm'));
			await expectFits(creatorPage, testInfo, `share-${locale}`);
			await creatorContext.close();

			await page.setViewportSize(NARROW);
			await context.addCookies([{ name: 'tarkana-locale', value: locale, url: BASE }]);
			await page.goto(`/duel/${publicId}`);
			await page.waitForLoadState('networkidle');
			await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
			await expect(page).toHaveTitle(/Tarkana/);
			await expect(page).not.toHaveTitle(/Challenge from/);
			await expect(page.getByText(t('duelPage.rulesBody'))).toBeVisible();
			await expect(page.getByText(t('duelPage.acceptNotice'))).toBeVisible();
			await expectNoEnglish(page, locale, [
				'duelPage.subtitle',
				'duelPage.rulesTitle',
				'duelPage.acceptanceTitle',
				'duelPage.acceptNotice'
			]);
			await expectFits(page, testInfo, `invitation-${locale}`);

			const acceptButton = page.getByRole('button', { name: t('duel.acceptCta') });
			await page.route('**/api/duel/accept', (route) => route.abort(), { times: 1 });
			await acceptButton.click();
			await expect(page.getByText(t('duelPage.acceptNetworkError'))).toBeVisible();

			const accepted = page.waitForResponse('**/api/duel/accept');
			await acceptButton.click();
			const { data: attempt } = await (await accepted).json();

			// A reload of a just-accepted duel still asks before resuming.
			await expect(page.getByRole('radio').first()).toBeVisible();
			await expect(page.getByRole('dialog')).toBeHidden();
			await page.reload();
			const resume = page
				.getByRole('dialog')
				.getByRole('button', { name: t('resume.continue'), exact: true });
			await resume.click();
			const choice = page.getByRole('radio').first();
			for (let index = 0; index < attempt.questions.length; index++) {
				await expect(choice).toBeEnabled({ timeout: 10_000 });
				await choice.click();
				await page.getByRole('button', { name: t('arena.submit') }).click();
			}

			await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('duel.comparisonTitle'), {
				timeout: 15_000
			});
			await page.waitForLoadState('networkidle');
			await expect(page.getByRole('table', { name: t('duelPage.matrixLabel') })).toBeVisible();
			await expect(page.getByRole('table', { name: t('duelPage.standingsLabel') })).toBeVisible();
			await expect(page.getByText(t('duelPage.unrated'))).toBeVisible();
			await expectNoEnglish(page, locale, [
				'duelPage.reasoningScore',
				'duelPage.totalTime',
				'duelPage.puzzleOutcomes',
				'duelPage.breakdownTitle',
				'duelPage.unrated',
				'duelPage.colContender',
				'duelPage.playStandard',
				'duelPage.copyDuelLink'
			]);
			await expectFits(page, testInfo, `comparison-${locale}`);
		} finally {
			await host.dispose();
		}
	});
}
