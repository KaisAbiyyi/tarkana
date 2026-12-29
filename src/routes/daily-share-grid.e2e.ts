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

test.describe('Daily share grid', () => {
	test('guest: finish daily -> open share -> copy the grid of this round', async ({
		page,
		context
	}) => {
		test.slow();
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.setViewportSize({ width: 320, height: 720 });
		await page.goto('/daily');

		const sessionId = await playDaily(page.request);
		// The real results of this round, as the result screen receives them.
		const finish = await page.request.post('/api/challenge/finish', { data: { sessionId } });
		const { review } = (await finish.json()).data;

		await page.goto(`/result/${sessionId}`);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Share Result' }).click();

		const dialog = page.getByRole('dialog');
		await expect(dialog.getByTestId('daily-share-preview')).toBeVisible();
		expect(
			await dialog.evaluate((node) =>
				[node, ...node.querySelectorAll('*')].every(
					(item) => item.getBoundingClientRect().right <= window.innerWidth + 8
				)
			)
		).toBe(true);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
		).toBeLessThanOrEqual(0);

		await dialog.getByRole('button', { name: 'Copy Result Text' }).click();
		await expect(dialog.getByRole('button', { name: 'Copied to Clipboard!' })).toBeVisible();
		const copied = await page.evaluate(() => navigator.clipboard.readText());
		const lines = copied.replaceAll('\r', '').split('\n');

		const tiles = [...review]
			.sort((a, b) => a.orderIndex - b.orderIndex)
			.map((q) =>
				!q.isCorrect ? 'miss' : q.timeSpentSeconds <= q.timeLimitSeconds / 2 ? 'fast' : 'slow'
			);
		expect(
			await dialog
				.locator('[data-tile]')
				.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile')))
		).toEqual(tiles);
		const correct = review.filter((q: { isCorrect: boolean }) => q.isCorrect).length;
		expect(lines[0]).toMatch(new RegExp(`^Tarkana Daily #\\d+ · ${correct}/10 · Streak 1$`));
		// A guest is not ranked, so there is no percentile line.
		expect(lines).toHaveLength(2);
		expect(lines[1]).toMatch(/\/share\/shr_[\w-]+$/);
		for (const q of review) {
			expect(copied).not.toContain(q.prompt);
			expect(copied).not.toContain(q.explanation);
		}

		const shared = await page.context().newPage();
		await shared.goto(lines[1]);
		const ogImage = await shared.locator('meta[property="og:image"]').getAttribute('content');
		expect(ogImage).toContain('/api/og/share/');
		const card = await page.request.get(new URL(ogImage!).pathname);
		expect(card.headers()['content-type']).toBe('image/png');
	});
});
