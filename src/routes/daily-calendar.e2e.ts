import { expect, test } from '@playwright/test';

const currentMonth = () => new Date().toISOString().slice(0, 7);

test.describe('Daily Challenge history calendar', () => {
	test('a new guest sees an empty current month with navigation blocked, at 390px', async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/daily');

		await expect(page.getByRole('grid')).toBeVisible();
		await expect(page.getByText(/No completed dailies yet/)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Previous month' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
		await expect(page.getByRole('button', { name: 'Next month' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);

		// The grid is one tab stop, driven by arrow keys.
		const today = page.locator('[aria-current="date"]');
		await today.focus();
		await page.keyboard.press('Home');
		await expect(page.locator('[data-date]:focus')).toHaveCount(1);
		await expect(page.locator('[data-date][tabindex="0"]')).toHaveCount(1);
	});

	test('a calendar failure can be retried and leaves the daily page usable', async ({ page }) => {
		let fail = true;
		await page.route('**/api/challenge/daily/calendar*', (route) =>
			fail ? route.fulfill({ status: 500, body: 'boom' }) : route.continue()
		);
		await page.goto('/daily');

		await expect(page.getByRole('alert')).toContainText('could not be loaded');
		await expect(page.getByRole('button', { name: 'Start Daily Challenge' })).toBeEnabled();

		fail = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await expect(page.getByRole('grid')).toBeVisible();
	});

	test('the API answers the current month and rejects bad or future months', async ({
		request
	}) => {
		const ok = await request.get('/api/challenge/daily/calendar');
		expect(ok.status()).toBe(200);
		expect((await ok.json()).data).toMatchObject({
			month: currentMonth(),
			hasHistory: false,
			days: []
		});

		for (const month of ['2026-13', 'abc', '9999-01', '']) {
			const bad = await request.get(`/api/challenge/daily/calendar?month=${month}`);
			expect(bad.status(), month).toBe(400);
		}
	});
});
