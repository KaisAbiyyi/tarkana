import { type Page } from '@playwright/test';
import { expect, test } from './e2e-test';

const TOTAL_QUESTIONS = 5;

async function startRound(page: Page): Promise<{ timeLimitSeconds: number }> {
	await page.goto('/challenge?session=quick&mode=symbol_pattern');
	await page.waitForLoadState('networkidle');
	const started = page.waitForResponse('**/api/challenge/start');
	await page.getByRole('button', { name: /^Start / }).click();
	return (await (await started).json()).data.currentQuestion;
}

function isSubmit(response: { url(): string }): boolean {
	return response.url().endsWith('/api/challenge/submit');
}

/** Answers the question on screen and waits for the server to accept it. */
async function answerCurrent(page: Page): Promise<void> {
	await page.locator('#answer-0:not([disabled])').click();
	const accepted = page.waitForResponse((response) => isSubmit(response) && response.ok());
	await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
	await accepted;
}

test.describe('Timed-out question', () => {
	test('expires with nothing selected, recovers from an early client clock and plays on', async ({
		page
	}) => {
		// Waits out most of a real time limit on the on-demand dev server.
		test.setTimeout(150_000);
		await page.clock.install();
		const { timeLimitSeconds } = await startRound(page);

		// The server only believes its own clock, so let the limit nearly pass for real and
		// then push the browser a little ahead of it.
		await page.waitForTimeout((timeLimitSeconds - 3) * 1000);
		await page.clock.fastForward(4000);

		const statuses: number[] = [];
		page.on('response', (response) => {
			if (isSubmit(response)) statuses.push(response.status());
		});
		const accepted = page.waitForResponse((response) => isSubmit(response) && response.ok(), {
			timeout: 15_000
		});
		await page.getByRole('button', { name: 'Submit answer (time expired)' }).click();
		const submitted = await accepted;

		expect(submitted.request().postDataJSON().selectedAnswer).toBeNull();
		expect(statuses[0]).toBe(409);
		expect(statuses.at(-1)).toBe(200);
		await expect(page.getByRole('alert')).toHaveCount(0);

		for (let index = 1; index < TOTAL_QUESTIONS; index += 1) {
			await answerCurrent(page);
		}

		await expect(page).toHaveURL(/\/result\//, { timeout: 30_000 });
		await expect(page.getByTestId('review-question-0')).toContainText('Timed out');
		await expect(page.getByTestId('review-question-1')).not.toContainText('Timed out');
	});

	test('a failed submit or finish shows an error and can be retried', async ({ page }) => {
		test.slow();
		await startRound(page);
		const alert = page.getByRole('alert');

		await page.route('**/api/challenge/submit', (route) => route.abort(), { times: 1 });
		await page.locator('#answer-0').click();
		await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
		await expect(alert).toContainText('Submission failed');
		// The choice stays locked, so the retry only resends it.
		await page.getByRole('button', { name: 'Submit answer', exact: true }).click();

		for (let index = 1; index < TOTAL_QUESTIONS - 1; index += 1) {
			await answerCurrent(page);
		}

		await page.route('**/api/challenge/finish', (route) => route.abort(), { times: 1 });
		await answerCurrent(page);
		await expect(alert).toContainText('Submission failed');

		await page.getByRole('button', { name: /Finishing/ }).click();
		await expect(page).toHaveURL(/\/result\//, { timeout: 30_000 });
	});
});
