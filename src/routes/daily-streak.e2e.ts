import { type APIRequestContext } from '@playwright/test';
import { expect, test } from './e2e-test';

async function playDaily(request: APIRequestContext): Promise<string> {
	const startRes = await request.post('/api/challenge/daily/start');
	expect(startRes.status()).toBe(200);
	const { data } = await startRes.json();
	let question = data.currentQuestion;

	for (let i = 0; i < data.totalQuestions; i++) {
		const submitRes = await request.post('/api/challenge/submit', {
			data: {
				sessionId: data.sessionId,
				sessionQuestionId: question.sessionQuestionId,
				selectedAnswer: question.choices[0],
				timeSpentSeconds: 3
			}
		});
		expect(submitRes.status()).toBe(200);
		question = (await submitRes.json()).data.nextQuestion;
	}
	return data.sessionId;
}

// One daily play only: guest submits share a per-IP rate limit across the whole suite.
// Suspicious completions are covered by finish-challenge-streak.spec.ts.
test.describe('Daily streak flow', () => {
	test('guest: unplayed header -> finish daily -> celebration that survives reload', async ({
		page
	}) => {
		// A full journey on the on-demand dev server: cold compiles count against it.
		test.slow();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/daily');
		const indicator = page.getByTestId('streak-indicator');
		await expect(indicator).toHaveAttribute('data-active', 'false');
		await expect(indicator).toHaveText('0');

		// page.request shares the browser's cookies, so this is the same guest.
		const sessionId = await playDaily(page.request);
		const finish = await page.request.post('/api/challenge/finish', { data: { sessionId } });
		expect((await finish.json()).data.dailyStreak).toMatchObject({
			outcome: 'started',
			streakLength: 1
		});
		await page.goto(`/result/${sessionId}`);

		const celebration = page.getByTestId('streak-celebration');
		await expect(celebration).toContainText('Day 1');
		await expect(page.getByTestId('streak-plus-one')).toBeVisible();
		await expect(indicator).toHaveAttribute('data-active', 'true');
		await expect(indicator).toHaveText('1');
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
		).toBeLessThanOrEqual(0);

		await page.reload();
		await expect(celebration).toContainText('Day 1');

		// The indicator is reachable by keyboard and leads to the daily page.
		await indicator.focus();
		await expect(indicator).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/daily/);
	});

	test('refreshes streak data once the UTC day rolls over while the page is open', async ({
		page
	}) => {
		await page.clock.install();
		await page.goto('/daily');
		await expect(page.getByTestId('streak-indicator')).toBeVisible();

		const refresh = page.waitForRequest((request) => request.url().includes('__data.json'));
		await page.clock.fastForward('24:00:05');
		await refresh;
		await expect(page.getByTestId('streak-indicator')).toBeVisible();
	});
});
