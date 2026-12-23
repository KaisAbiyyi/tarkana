import type { Page } from '@playwright/test';
import { expect, test } from './e2e-test';

/** The timed reveal is on screen with the whole sequence, then hides and unlocks the choices. */
async function expectReveal(page: Page, metadata: { memorize: string[]; revealSeconds: number }) {
	const choice = page.getByRole('radio').first();
	const reveal = page.getByText('Memorize now', { exact: true }).locator('..');
	await expect(reveal.locator('span[aria-label]')).toHaveCount(metadata.memorize.length);
	await expect(choice).toBeDisabled();
	await expect(page.getByText('Pattern hidden', { exact: true })).toBeVisible({
		timeout: (metadata.revealSeconds + 5) * 1000
	});
	await expect(reveal).toHaveCount(0);
	await expect(choice).toBeEnabled();
}

test('a memory duel shows the sequence to memorize, then hides it', async ({
	playwright,
	page
}) => {
	test.setTimeout(90_000);
	const creator = await playwright.request.newContext({ baseURL: 'http://127.0.0.1:4173' });

	try {
		const started = await creator.post('/api/challenge/start', {
			data: { challengeType: 'quick', selectedMode: 'memory_pattern' }
		});
		const { data: round } = await started.json();
		let question = round.currentQuestion;
		for (let index = 0; index < round.totalQuestions; index++) {
			const submitted = await creator.post('/api/challenge/submit', {
				data: {
					sessionId: round.sessionId,
					sessionQuestionId: question.sessionQuestionId,
					selectedAnswer: question.choices[0],
					timeSpentSeconds: 2
				}
			});
			question = (await submitted.json()).data.nextQuestion;
		}
		await creator.post('/api/challenge/finish', { data: { sessionId: round.sessionId } });
		const created = await creator.post('/api/duel/create', {
			data: { sessionId: round.sessionId }
		});
		const { data: duel } = await created.json();

		await page.goto(`/duel/${duel.publicId}`);
		await page.waitForLoadState('networkidle');
		const accepted = page.waitForResponse('**/api/duel/accept');
		await page.getByRole('button', { name: /Accept Duel/i }).click();
		const acceptBody = await (await accepted).json();
		const questions = acceptBody.data.questions;
		expect(questions).toHaveLength(round.totalQuestions);
		for (const item of questions) {
			expect(Object.keys(item.metadata).sort()).toEqual(['memorize', 'revealSeconds']);
			expect(item).not.toHaveProperty('correctAnswer');
			expect(item).not.toHaveProperty('generatedSeed');
		}

		await page.getByRole('button', { name: 'Resume', exact: true }).click();
		await expectReveal(page, questions[0].metadata);

		// The next question, delivered by the submit endpoint, reveals its own sequence.
		await page.getByRole('radio').first().click();
		await page.getByRole('button', { name: 'Submit answer' }).click();
		await expectReveal(page, questions[1].metadata);

		// Coming back to the round shows the reveal again.
		await page.reload();
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Resume', exact: true }).click();
		await expectReveal(page, questions[1].metadata);
	} finally {
		await creator.dispose();
	}
});
