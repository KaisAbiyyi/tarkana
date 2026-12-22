import { expect, test, type Page } from '@playwright/test';

// Records CSP violations from the first byte of every document.
async function watch(page: Page) {
	const violations: string[] = [];
	const fontUrls: string[] = [];
	await page.exposeFunction('reportViolation', (entry: string) => violations.push(entry));
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			(window as unknown as { reportViolation: (entry: string) => void }).reportViolation(
				`${event.violatedDirective} ${event.blockedURI}`
			);
		});
	});
	page.on('request', (request) => {
		if (request.resourceType() === 'font') fontUrls.push(request.url());
	});
	return { violations, fontUrls };
}

const loadedFamilies = (page: Page) =>
	page.evaluate(async () => {
		await document.fonts.ready;
		return [...document.fonts]
			.filter((face) => face.status === 'loaded')
			.map((face) => face.family.replaceAll('"', ''));
	});

for (const path of ['/', '/daily', '/challenge']) {
	test(`${path} loads the self-hosted fonts without CSP violations`, async ({ page, baseURL }) => {
		const { violations, fontUrls } = await watch(page);
		await page.goto(path);
		await page.waitForLoadState('networkidle');

		const families = await loadedFamilies(page);
		expect(families).toContain('IBM Plex Sans');
		expect(families).toContain('Bricolage Grotesque Variable');
		await expect(page.locator('body')).toHaveCSS('font-family', /^"IBM Plex Sans"/);
		await expect(page.locator('h1').first()).toHaveCSS(
			'font-family',
			/^"Bricolage Grotesque Variable"/
		);

		// Every declared weight resolves to a real face that can be fetched.
		const missing = await page.evaluate(async () => {
			const specs = [
				...[400, 500, 600, 700].map((weight) => `${weight} 16px "IBM Plex Sans"`),
				...[700, 800].map((weight) => `${weight} 32px "Bricolage Grotesque Variable"`)
			];
			const results = await Promise.all(
				specs.map(async (spec) => ((await document.fonts.load(spec)).length ? null : spec))
			);
			return results.filter(Boolean);
		});
		expect(missing).toEqual([]);

		expect(fontUrls.length).toBeGreaterThan(0);
		for (const url of fontUrls) expect(new URL(url).origin).toBe(new URL(baseURL!).origin);
		// Unused subsets stay unloaded. Cyrillic is allowed: the language picker shows "Русский".
		expect(fontUrls.filter((url) => /greek|vietnamese/.test(url))).toEqual([]);
		expect(violations).toEqual([]);
	});
}

test('Russian text loads the Cyrillic subset without CSP violations', async ({ page, baseURL }) => {
	const { violations, fontUrls } = await watch(page);
	await page.context().addCookies([{ name: 'tarkana-locale', value: 'ru', url: baseURL! }]);
	await page.goto('/');
	await page.waitForLoadState('networkidle');
	await loadedFamilies(page);

	expect(fontUrls.some((url) => /ibm-plex-sans-cyrillic-/.test(url))).toBe(true);
	expect(violations).toEqual([]);
});
