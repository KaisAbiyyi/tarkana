import { expect, test } from './e2e-test';

/** Stems of every English sentence a daily question or explanation can be built from. */
const ENGLISH =
	/Find the next|Memorize the sequence|solved more|is left of|did not take|the switch is on|immediately|sequence:|Who (solved|took|told|is)|The (order|selected|answer|hidden|two|switch|full)|first appeared|Symbol \d was|is above/;

test('a daily in another language is localized in play, on resume and in the review', async ({
	page,
	context,
	baseURL
}) => {
	test.setTimeout(120_000);
	const speak = (locale: string) =>
		context.addCookies([{ name: 'tarkana-locale', value: locale, url: baseURL! }]);
	await speak('id');

	await page.goto('/daily');
	await page.waitForLoadState('networkidle');
	// The daily landing page itself is not translated yet.
	await page.getByRole('button', { name: 'Start Daily Challenge' }).click();
	await expect(page).toHaveURL(/\/challenge$/);

	const prompt = page.locator('.live-main h2').first();
	const choice = page.getByRole('radio').first();
	const resume = async (label: string) => {
		await page.reload();
		await page.waitForLoadState('networkidle');
		await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
	};

	for (let number = 1; number <= 10; number++) {
		await expect(page.getByText(`Soal ${number}`, { exact: true })).toBeVisible();
		await expect(prompt).not.toHaveText(ENGLISH);

		if (number === 2) {
			// The same question after a language change, and back again.
			const indonesian = await prompt.innerText();
			await speak('en');
			await resume('Resume');
			await expect(page.getByText('Question 2', { exact: true })).toBeVisible();
			await expect(prompt).toHaveText(ENGLISH);
			await speak('id');
			await resume('Lanjutkan');
			await expect(prompt).toHaveText(indonesian, { useInnerText: true });
		}

		// Memory rounds keep the choices locked until the reveal ends.
		await expect(choice).toBeEnabled({ timeout: 10_000 });
		await choice.click();
		await page.getByRole('button', { name: 'Kirim Jawaban' }).click();
	}

	await expect(page).toHaveURL(/\/result\//, { timeout: 15_000 });
	const cards = page.locator('[data-testid^="review-question-"]');
	await expect(cards).toHaveCount(10);
	for (const card of await cards.all()) {
		await expect(card.getByText('Penjelasan')).toBeVisible();
		await expect(card).not.toHaveText(ENGLISH);
	}
});
