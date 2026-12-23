import type { Page } from '@playwright/test';
import { LOCALES, getTextDirection, translate, type Locale, type MessageKey } from '../lib/i18n';
import { expect, test } from './e2e-test';

const BASE = 'http://127.0.0.1:4173';

async function setLocale(page: Page, locale: Locale) {
	await page.context().addCookies([{ name: 'tarkana-locale', value: locale, url: BASE }]);
}

/** Plays a round as the page's guest and returns the session id. */
async function playRound(page: Page, challengeType: 'quick' | 'daily' = 'quick') {
	const started =
		challengeType === 'daily'
			? await page.request.post('/api/challenge/daily/start')
			: await page.request.post('/api/challenge/start', { data: { challengeType } });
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
	return round.sessionId as string;
}

/** Elements that stick out of the screen and are not inside their own scroll area. */
function overflowing(page: Page) {
	return page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		const scrolls = (element: Element) => {
			for (let node = element.parentElement; node; node = node.parentElement) {
				if (['auto', 'scroll', 'hidden'].includes(getComputedStyle(node).overflowX)) return true;
			}
			return false;
		};
		const found = [...document.querySelectorAll('body *')]
			.filter((element) => {
				const box = element.getBoundingClientRect();
				return box.width > 1 && (box.right > width + 1 || box.left < -1) && !scrolls(element);
			})
			.map((element) => `${element.tagName} ${element.textContent?.trim().slice(0, 40)}`);
		const scroll = document.documentElement.scrollWidth - width;
		return scroll > 0 ? [`page scrolls ${scroll}px`, ...found.slice(0, 8)] : found.slice(0, 8);
	});
}

test('a daily result with its streak card fits 320px in every language', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 320, height: 720 });
	const sessionId = await playRound(page, 'daily');
	const problems: string[] = [];

	for (const locale of LOCALES) {
		await setLocale(page, locale);
		await page.goto(`/result/${sessionId}`);
		await page.waitForLoadState('networkidle');
		await expect(page.getByTestId('streak-celebration')).toBeVisible();
		problems.push(...(await overflowing(page)).map((problem) => `${locale}: ${problem}`));
	}

	expect(problems).toEqual([]);
});

test('the result page fits 320px and is translated in every language', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 320, height: 720 });
	const sessionId = await playRound(page);
	const problems: string[] = [];

	for (const locale of LOCALES) {
		await setLocale(page, locale);
		await page.goto(`/result/${sessionId}`);
		await page.waitForLoadState('networkidle');
		await expect(page.locator('html')).toHaveAttribute('dir', getTextDirection(locale));
		await expect(page).toHaveTitle(translate(locale, 'result.title'));
		await expect(
			page.getByRole('button', { name: translate(locale, 'result.shareResult') })
		).toBeVisible();
		await expect(page.getByTestId('guest-claim-banner')).toContainText(
			translate(locale, 'result.saveProgress')
		);
		const text = await page.locator('main').innerText();
		for (const key of ['result.reasoningScore', 'result.sessionResult'] as MessageKey[]) {
			expect(text.toLowerCase(), locale).toContain(translate(locale, key).toLowerCase());
		}
		problems.push(...(await overflowing(page)).map((problem) => `${locale}: ${problem}`));
	}

	expect(problems).toEqual([]);
});

/** Contrast of an element's text against its own background, per WCAG 2.1. */
function contrast(element: Element) {
	const luminance = (color: string) => {
		const canvas = document.createElement('canvas').getContext('2d')!;
		canvas.fillStyle = color;
		canvas.fillRect(0, 0, 1, 1);
		const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
			const channel = value / 255;
			return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
	};
	const style = getComputedStyle(element);
	const [high, low] = [luminance(style.color), luminance(style.backgroundColor)].sort(
		(a, b) => b - a
	);
	return (high! + 0.05) / (low! + 0.05);
}

for (const locale of ['id', 'de', 'ar'] as const) {
	test(`a failed share link can be retried in ${locale}`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await setLocale(page, locale);
		await page.goto(`/result/${await playRound(page)}`);
		await page.waitForLoadState('networkidle');

		let calls = 0;
		await page.route('**/api/share/create', (route) => {
			calls++;
			if (calls === 1) return route.fulfill({ status: 500, json: { ok: false } });
			if (calls === 2) return route.abort();
			return route.continue();
		});
		const button = page.getByRole('button', { name: translate(locale, 'result.shareResult') });
		const alert = page.getByRole('alert').filter({
			hasText: translate(locale, 'share.createFailed')
		});

		const refused = page.waitForResponse('**/api/share/create');
		await button.click();
		await refused;
		await expect(alert).toBeVisible();
		await expect(button).toBeEnabled();
		await page.screenshot({
			path: testInfo.outputPath(`result-320-${locale}.png`),
			fullPage: true
		});

		const dropped = page.waitForEvent('requestfailed');
		await button.click();
		await dropped;
		await expect(alert).toBeVisible();
		await expect(button).toBeEnabled();

		await button.click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toBeVisible();
		await expect(alert).toHaveCount(0);
		for (const link of await dialog.locator('a[target="_blank"]').all()) {
			expect(await link.evaluate(contrast)).toBeGreaterThanOrEqual(4.5);
		}

		await page.setViewportSize({ width: 1280, height: 900 });
		await page.screenshot({ path: testInfo.outputPath(`dialog-desktop-${locale}.png`) });
		await dialog.getByRole('button', { name: translate(locale, 'share.closeDialog') }).click();
		await page.screenshot({
			path: testInfo.outputPath(`result-desktop-${locale}.png`),
			fullPage: true
		});
	});
}
