import { translate } from '../lib/i18n';
import { expect, test } from './e2e-test';

test('the daily leaderboard tab is translated', async ({ page, context, baseURL }) => {
	await context.addCookies([{ name: 'tarkana-locale', value: 'id', url: baseURL! }]);
	await page.goto('/leaderboard?tab=daily');

	await expect(page.getByLabel(translate('id', 'leaderboard.dateUtc'))).toBeVisible();
	await expect(
		page.getByText(translate('id', 'leaderboard.weeklyResetIn'), { exact: true })
	).toBeVisible();
	await expect(page.locator('main')).not.toContainText(/Resets In|Date \(UTC\)/i);
});

test('a guest at zero sees no rating drop and no promise of a rating', async ({ page }) => {
	await page.goto('/');
	const started = await page.request.post('/api/challenge/start', {
		data: { challengeType: 'quick' }
	});
	const { data: round } = await started.json();
	let question = round.currentQuestion;
	// A wrong or a random choice: the round is scored far below the 50% line.
	for (let index = 0; index < round.totalQuestions; index++) {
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
	const finished = await page.request.post('/api/challenge/finish', {
		data: { sessionId: round.sessionId }
	});
	const { data: result } = await finished.json();

	await page.goto(`/result/${round.sessionId}`);
	await expect(page.getByText(translate('en', 'result.guestClaimPrompt'))).toBeVisible();
	const change = page.getByText(translate('en', 'result.ratingChange'), { exact: true });
	await expect(change.locator('xpath=..')).not.toContainText('-10');
	expect(result.ratingAfter).toBeGreaterThanOrEqual(0);
});
