import type { Page } from '@playwright/test';
import { translate } from '../lib/i18n';
import { expect, test } from './e2e-test';

const BASE = 'http://127.0.0.1:4173';

/** One participant language per case, with the arena labels the test clicks. */
const CASES = [
	{ creator: 'id', player: 'es' as const, resume: 'Continuar', submit: 'Enviar respuesta' },
	{ creator: 'es', player: 'id' as const, resume: 'Lanjutkan', submit: 'Kirim Jawaban' }
];

async function resumeRound(page: Page, label: string) {
	await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
}

for (const { creator, player, resume, submit } of CASES) {
	test(`a duel made in ${creator} is played and reviewed in ${player}`, async ({
		playwright,
		page,
		context
	}) => {
		test.setTimeout(90_000);
		const host = await playwright.request.newContext({
			baseURL: BASE,
			storageState: {
				origins: [],
				cookies: [
					{
						name: 'tarkana-locale',
						value: creator,
						domain: '127.0.0.1',
						path: '/',
						expires: -1,
						httpOnly: true,
						secure: false,
						sameSite: 'Lax'
					}
				]
			}
		});

		try {
			const started = await host.post('/api/challenge/start', {
				data: { challengeType: 'quick' }
			});
			const { data: round } = await started.json();
			const creatorPrompts: string[] = [];
			let question = round.currentQuestion;
			for (let index = 0; index < round.totalQuestions; index++) {
				creatorPrompts.push(question.prompt);
				const submitted = await host.post('/api/challenge/submit', {
					data: {
						sessionId: round.sessionId,
						sessionQuestionId: question.sessionQuestionId,
						selectedAnswer: question.choices[0],
						timeSpentSeconds: 2
					}
				});
				question = (await submitted.json()).data.nextQuestion;
			}
			await host.post('/api/challenge/finish', { data: { sessionId: round.sessionId } });
			const created = await host.post('/api/duel/create', {
				data: { sessionId: round.sessionId }
			});
			const { data: duel } = await created.json();

			await context.addCookies([{ name: 'tarkana-locale', value: player, url: BASE }]);
			await page.goto(`/duel/${duel.publicId}`);
			await page.waitForLoadState('networkidle');
			const accepted = page.waitForResponse('**/api/duel/accept');
			await page.getByRole('button', { name: /Aceptar duelo|Terima/i }).click();
			const { data: attempt } = await (await accepted).json();
			const prompts: string[] = attempt.questions.map((item: { prompt: string }) => item.prompt);
			prompts.forEach((prompt, index) => expect(prompt).not.toBe(creatorPrompts[index]));

			const heading = page.locator('.live-main h2').first();
			const choice = page.getByRole('radio').first();
			// Accepting opens the first question itself; only the reload below asks to resume.
			await expect(choice).toBeVisible();
			await expect(page.getByRole('dialog')).toBeHidden();
			for (let index = 0; index < prompts.length; index++) {
				if (index === 1) {
					await page.reload();
					await page.waitForLoadState('networkidle');
					await resumeRound(page, resume);
				}
				// Shape and memory prompts are split into tiles; the others show the sentence whole.
				const type = attempt.questions[index].questionType;
				if (type === 'number_sequence' || type === 'mini_deduction') {
					await expect(heading).toHaveText(prompts[index]!);
				}
				await expect(choice).toBeEnabled({ timeout: 10_000 });
				await choice.click();
				// The next pass may reload: let the answer reach the server first.
				const answered = page.waitForResponse('**/api/challenge/submit');
				await page.getByRole('button', { name: submit }).click();
				expect((await answered).ok()).toBe(true);
			}

			await expect(
				page.getByRole('heading', { name: translate(player, 'duel.comparisonTitle') })
			).toBeVisible({ timeout: 15_000 });
			await page.goto(`/result/${attempt.sessionId}`);
			const cards = page.locator('[data-testid^="review-question-"]');
			await expect(cards).toHaveCount(prompts.length);
			for (const [index, card] of (await cards.all()).entries()) {
				await expect(card).not.toContainText(creatorPrompts[index]!);
				const type = attempt.questions[index].questionType;
				if (type === 'number_sequence' || type === 'mini_deduction') {
					await expect(card).toContainText(prompts[index]!);
				}
			}
		} finally {
			await host.dispose();
		}
	});
}
