import { expect, test, type Page } from '@playwright/test';

const horizontalOverflow = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function open(page: Page, baseURL: string, locale: string, width: number, path: string) {
	await page.context().addCookies([{ name: 'tarkana-locale', value: locale, url: baseURL }]);
	await page.setViewportSize({ width, height: 800 });
	await page.goto(path);
	await page.waitForLoadState('networkidle');
	await page.evaluate(() => document.fonts.ready);
}

test('/daily does not scroll sideways at 320px in Russian', async ({ page, baseURL }) => {
	await open(page, baseURL!, 'ru', 320, '/daily');
	await expect(page.getByTestId('streak-indicator')).toBeVisible();
	await expect(page.locator('h1')).toBeVisible();
	expect(await horizontalOverflow(page)).toBe(0);
});

for (const [locale, width] of [
	['ru', 320],
	['ar', 768],
	['de', 1024],
	['ru', 1280]
] as const) {
	test(`guest header is one row at ${width}px (${locale})`, async ({ page, baseURL }) => {
		await open(page, baseURL!, locale, width, '/daily');
		await expect(page.getByTestId('streak-indicator')).toBeVisible();
		const header = await page.locator('header').first().boundingBox();
		expect(header!.height).toBeLessThanOrEqual(85);
		expect(await horizontalOverflow(page)).toBe(0);
	});
}

test('the collapsed menu reaches every link by keyboard', async ({ page, baseURL }) => {
	await open(page, baseURL!, 'en', 1024, '/daily');
	const header = page.locator('header').first();
	const button = header.getByRole('button', { name: 'Toggle navigation menu' });
	await expect(button).toHaveAttribute('aria-expanded', 'false');

	await button.focus();
	await page.keyboard.press('Enter');
	await expect(button).toHaveAttribute('aria-expanded', 'true');
	for (const name of ['Daily Challenge', 'Challenge', 'Leaderboard']) {
		await page.keyboard.press('Tab');
		await expect(header.getByRole('link', { name, exact: true })).toBeFocused();
	}
});
