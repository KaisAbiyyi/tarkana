import { expect, test } from '@playwright/test';

test('a memory round shows the sequence to memorize, then hides it', async ({ page }) => {
	await page.goto('/challenge?session=quick&mode=memory_pattern');
	await page.waitForLoadState('networkidle');

	const started = page.waitForResponse('**/api/challenge/start');
	await page.getByRole('button', { name: 'Start Pattern Memory' }).click();
	const { data } = await (await started).json();

	const { memorize, revealSeconds } = data.currentQuestion.metadata;
	expect(Object.keys(data.currentQuestion.metadata).sort()).toEqual(['memorize', 'revealSeconds']);

	const reveal = page.getByText('Memorize now', { exact: true }).locator('..');
	await expect(reveal.locator('span[aria-label]')).toHaveCount(memorize.length);
	await expect(page.getByText('Pattern hidden', { exact: true })).toBeVisible({
		timeout: (revealSeconds + 5) * 1000
	});
});
