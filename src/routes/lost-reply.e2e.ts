import type { Page } from '@playwright/test';
import { expect, test } from './e2e-test';

/** The server handles the next request to `path`, but its reply never reaches the page. */
async function loseNextReply(page: Page, path: string) {
	await page.route(
		`**${path}`,
		async (route) => {
			await route.fetch();
			await route.abort('connectionreset');
		},
		{ times: 1 }
	);
}

/** Answers every question but the last over the API, leaving the round ready in the arena. */
async function playToLast(page: Page, startPath: string, body?: object) {
	const started = await page.request.post(startPath, { data: body });
	const { data: round } = await started.json();
	let question = round.currentQuestion;
	for (let index = 0; index < round.totalQuestions - 1; index++) {
		const submitted = await page.request.post('/api/challenge/submit', {
			data: {
				sessionId: round.sessionId,
				sessionQuestionId: question.sessionQuestionId,
				selectedAnswer: question.choices[0],
				timeSpentSeconds: 1
			}
		});
		question = (await submitted.json()).data.nextQuestion;
	}
	return round as { sessionId: string; totalQuestions: number };
}

async function resume(page: Page) {
	await page.goto('/challenge');
	await page.getByRole('dialog').getByRole('button', { name: 'Resume' }).click();
}

async function answer(page: Page) {
	const choice = page.getByRole('radio').first();
	await expect(choice).toBeEnabled({ timeout: 10_000 });
	await choice.click();
	await page.getByRole('button', { name: 'Submit Answer' }).click();
}

const lastQuestionRounds = [
	{ name: 'quick', path: '/api/challenge/start', body: { challengeType: 'quick' } },
	{ name: 'daily', path: '/api/challenge/daily/start', body: undefined }
];

test('a lost reply on a middle question is recovered by submitting again', async ({ page }) => {
	await page.goto('/');
	await page.request.post('/api/challenge/start', { data: { challengeType: 'quick' } });
	await resume(page);

	await loseNextReply(page, '/api/challenge/submit');
	await answer(page);
	await expect(page.getByRole('alert')).toContainText('Submission failed');

	// The answer may already be saved, so the choice cannot change before it is resent.
	const other = page.getByRole('radio').nth(1);
	await expect(other).toBeDisabled();
	await page.keyboard.press('b');
	await expect(other).not.toBeChecked();
	await expect(page.getByRole('radio').first()).toBeChecked();

	await page.getByRole('button', { name: 'Submit Answer' }).click();
	await expect(page.getByText('Question 2', { exact: true })).toBeVisible();
});

for (const { name, path, body } of lastQuestionRounds) {
	for (const entry of ['/challenge', '/daily']) {
		if (entry === '/daily' && name !== 'daily') continue;

		test(`a ${name} round with a lost last reply is finished from ${entry}`, async ({ page }) => {
			test.setTimeout(60_000);
			await page.goto('/');
			const round = await playToLast(page, path, body);
			await resume(page);
			await loseNextReply(page, '/api/challenge/submit');
			await answer(page);
			await expect(page.getByRole('alert')).toContainText('Submission failed');

			// Finishing fails once too: the player is told and can retry.
			await loseNextReply(page, '/api/challenge/finish');
			await page.goto(entry);
			await expect(page.getByRole('alert')).toContainText('Connection');
			await page.getByRole('button', { name: 'Try again' }).click();

			await expect(page).toHaveURL(new RegExp(`/result/${round.sessionId}$`));
			await expect(page.locator('[data-testid^="review-question-"]')).toHaveCount(
				round.totalQuestions
			);
		});
	}
}

test('a lost last reply is recovered by submitting again, without reloading', async ({ page }) => {
	await page.goto('/');
	const round = await playToLast(page, '/api/challenge/daily/start');
	await resume(page);
	await loseNextReply(page, '/api/challenge/submit');
	await answer(page);
	await page.getByRole('button', { name: 'Submit Answer' }).click();

	await expect(page).toHaveURL(new RegExp(`/result/${round.sessionId}$`), { timeout: 15_000 });
});
