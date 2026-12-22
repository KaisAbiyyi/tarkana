import { expect, test } from '@playwright/test';

// No answers are submitted: guest submits share a per-IP rate limit across the whole suite.
test('fresh daily start opens the first question; returning shows the dialog', async ({ page }) => {
	await page.goto('/daily');
	await page.waitForLoadState('networkidle');

	// Record any dialog that is ever inserted, however briefly.
	await page.evaluate(() => {
		new MutationObserver(() => {
			if (document.querySelector('[role="dialog"]')) document.body.dataset.sawDialog = 'true';
		}).observe(document.body, { childList: true, subtree: true });
	});

	await page.getByRole('button', { name: 'Start Daily Challenge' }).click();
	await expect(page).toHaveURL(/\/challenge$/);

	const firstQuestion = page.getByText('Question 1', { exact: true });
	const dialog = page.getByRole('dialog', { name: 'Today’s Daily Challenge' });
	await expect(firstQuestion).toBeVisible();
	await expect(dialog).toBeHidden();
	await expect(page.locator('body')).not.toHaveAttribute('data-saw-dialog');

	// Browser back, then the in-app Resume link: same document, hint already used.
	await page.goBack();
	await page.getByRole('link', { name: 'Resume Challenge' }).click();
	await expect(dialog).toBeVisible();

	// Back and forward over the history entry of the fresh start.
	await page.goBack();
	await expect(page).toHaveURL(/\/daily$/);
	await page.goForward();
	await expect(dialog).toBeVisible();

	await page.reload();
	await expect(dialog).toBeVisible();

	await dialog.getByRole('button', { name: 'Resume' }).click();
	await expect(dialog).toBeHidden();
	await expect(firstQuestion).toBeVisible();
});
