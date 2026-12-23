import { type Page } from '@playwright/test';
import { expect, test } from './e2e-test';

const ORIGIN = 'http://127.0.0.1:4173';

/** Plays a quick English round through the API as the page's guest, taking the first choice. */
async function playRound(page: Page, selectedMode: string): Promise<string> {
	const started = await page.request.post('/api/challenge/start', {
		data: { challengeType: 'quick', selectedMode }
	});
	expect(started.status()).toBe(200);
	const { sessionId, totalQuestions, currentQuestion } = (await started.json()).data;

	let question = currentQuestion;
	for (let index = 0; index < totalQuestions; index += 1) {
		const submitted = await page.request.post('/api/challenge/submit', {
			data: {
				sessionId,
				sessionQuestionId: question.sessionQuestionId,
				selectedAnswer: question.choices[0],
				timeSpentSeconds: 2
			}
		});
		expect(submitted.status()).toBe(200);
		question = (await submitted.json()).data.nextQuestion;
	}
	const finished = await page.request.post('/api/challenge/finish', { data: { sessionId } });
	expect(finished.status()).toBe(200);
	return sessionId;
}

test.describe('Result review prompts', () => {
	test('draws symbol prompts as shapes in both languages, down to 320px', async ({
		page
	}, testInfo) => {
		const sessionId = await playRound(page, 'symbol_pattern');
		const card = page.getByTestId('review-question-0');

		for (const [locale, instruction, unknown] of [
			['en', 'Find the next symbol', 'Unknown symbol'],
			['id', 'Temukan simbol berikutnya', 'Simbol tidak diketahui']
		] as const) {
			await page.context().addCookies([{ name: 'tarkana-locale', value: locale, url: ORIGIN }]);
			for (const width of [320, 1280]) {
				await page.setViewportSize({ width, height: 800 });
				await page.goto(`/result/${sessionId}`);

				await expect(card.getByRole('heading', { name: instruction, exact: true })).toBeVisible();
				const shapes = card.getByRole('group');
				await expect(shapes.getByRole('img', { name: unknown })).toBeVisible();
				await expect(shapes.locator('svg')).toHaveCount(5);
				await expect(page.locator('main')).not.toContainText('triangle-');
				await expect(page.locator('main')).not.toContainText(' | ');
				expect(await shapes.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
				await card.screenshot({ path: testInfo.outputPath(`symbol-${locale}-${width}.png`) });
			}
		}
	});

	test('translates a stored English number prompt for an Indonesian viewer', async ({ page }) => {
		const sessionId = await playRound(page, 'number_sequence');
		await page.context().addCookies([{ name: 'tarkana-locale', value: 'id', url: ORIGIN }]);
		await page.goto(`/result/${sessionId}`);

		await expect(
			page.getByTestId('review-question-0').getByRole('heading', {
				name: /^Temukan angka berikutnya: /
			})
		).toBeVisible();
	});
});
