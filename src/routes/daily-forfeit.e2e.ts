import { expect, test } from '@playwright/test';

test('guest is warned and must confirm before forfeiting an unfinished daily', async ({ page }) => {
	const abandonRequests: string[] = [];
	page.on('request', (request) => {
		if (request.url().endsWith('/api/challenge/abandon')) abandonRequests.push(request.method());
	});

	await page.goto('/daily');
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Start Daily Challenge' }).click();
	await expect(page).toHaveURL(/\/challenge$/);

	await page.goto('/challenge');
	const dialog = page.getByRole('dialog', { name: 'Today’s Daily Challenge' });
	await expect(dialog).toContainText('only attempt for today');

	await dialog.getByRole('button', { name: 'Forfeit today’s daily' }).click();
	await page.getByRole('button', { name: 'Go back' }).click();
	await expect(dialog.getByRole('button', { name: 'Resume' })).toBeFocused();
	expect(abandonRequests).toEqual([]);

	// Going back leaves the attempt resumable after a reload.
	await page.reload();
	await page.waitForLoadState('networkidle');
	await expect(dialog.getByRole('button', { name: 'Resume' })).toBeVisible();

	await dialog.getByRole('button', { name: 'Forfeit today’s daily' }).click();
	await page.getByRole('button', { name: 'Yes, forfeit it' }).click();

	await expect(page).toHaveURL(/\/daily$/);
	await expect(page.getByRole('heading', { name: 'Attempt Forfeited' })).toBeVisible();
	expect(abandonRequests).toEqual(['POST']);
});
