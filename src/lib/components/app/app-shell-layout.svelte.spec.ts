import { page } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { LOCALES, getTextDirection } from '$lib/i18n';
import type { ProfileSummary } from '$lib/shared/types/auth';
import '../../../routes/layout.css';
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/700.css';
import Harness from './AppShellHarness.test.svelte';
import PublicHarness from './PublicShellHarness.test.svelte';

// Worst case: a 32 character name of the widest glyph, a long rank and a four digit rating.
const player: ProfileSummary = {
	id: 'layout-qa',
	displayName: 'W'.repeat(32),
	role: 'user',
	rating: 2999,
	rank: 'Platinum Strategist'
};
const admin: ProfileSummary = { ...player, role: 'admin' };

const variants = [
	{ name: 'signed out', profile: null, section: 'app' },
	{ name: 'signed in', profile: player, section: 'app' },
	{ name: 'signed in as admin', profile: admin, section: 'app' },
	{ name: 'admin section', profile: admin, section: 'admin' }
] as const;

const visible = (element: Element) => element.getClientRects().length > 0;

// Everything the header draws; the panel behind a closed menu has no boxes.
function headerProblems(header: HTMLElement, maxHeight = 85): string[] {
	const problems: string[] = [];
	const height = header.getBoundingClientRect().height;
	// By default one row is at most 80px; a second row adds at least 40px.
	if (height > maxHeight) problems.push(`height ${Math.round(height)}px`);
	const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
	if (overflow > 0) problems.push(`${overflow}px horizontal scroll`);
	const row = header.firstElementChild!;
	if (row.scrollWidth > row.clientWidth) {
		problems.push(`row ${row.scrollWidth - row.clientWidth}px too narrow`);
	}

	const items = [...header.querySelectorAll('a, button, select, p, [aria-label^="Rank"], form')]
		.filter((item) => item.tagName !== 'FORM' || item.getAttribute('action') === '/auth/logout')
		.filter(visible)
		.map((item) => ({ item, box: item.getBoundingClientRect() }));
	// A squeezed link lets its text spill over the neighbour while the boxes stay apart.
	for (const { item } of items) {
		if (item.tagName === 'A' && item.scrollWidth > item.clientWidth + 1) {
			problems.push(`${item.textContent?.trim()} spills out of its box`);
		}
	}
	for (const [index, a] of items.entries()) {
		for (const b of items.slice(index + 1)) {
			if (a.item.contains(b.item) || b.item.contains(a.item)) continue;
			const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
			const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
			if (x > 1 && y > 1) {
				problems.push(`${a.item.textContent?.trim()} overlaps ${b.item.textContent?.trim()}`);
			}
		}
	}
	return problems;
}

async function failures(width: number): Promise<string[]> {
	await page.viewport(width, 800);
	const found: string[] = [];
	for (const { name, profile, section } of variants) {
		for (const locale of LOCALES) {
			document.documentElement.dir = getTextDirection(locale);
			const screen = render(Harness, { locale, profile, section });
			await document.fonts.ready;
			const header = screen.container.querySelector('header')!;
			found.push(...headerProblems(header).map((problem) => `${name} ${locale}: ${problem}`));
			screen.unmount();
		}
	}
	return found;
}

afterEach(() => {
	document.documentElement.dir = 'ltr';
});

describe('app header layout', () => {
	// Signed out and players switch to inline navigation at 1280px, admins at 1440px.
	it.each([320, 768, 1024, 1279, 1280, 1366, 1439, 1440, 1536, 1920])(
		'stays on one row in every language at %ipx',
		async (width) => {
			expect(await failures(width)).toEqual([]);
		}
	);

	it.each([
		['signed out', null, 3, [1280, 1366, 1440, 1536]],
		['signed in', player, 6, [1280, 1366, 1440, 1536]],
		['admin', admin, 7, [1440, 1536]]
	] as const)(
		'shows every link inline to %s visitors in every language',
		async (_name, profile, count, widths) => {
			for (const width of widths) {
				await page.viewport(width, 800);
				for (const locale of LOCALES) {
					const screen = render(Harness, { locale, profile });
					const links = [...screen.container.querySelectorAll('header nav a')];

					expect(links.filter(visible).length, `${locale} at ${width}px`).toBe(count);
					const button = screen.container.querySelector('header button[aria-expanded]')!;
					expect(visible(button), `${locale} at ${width}px`).toBe(false);
					screen.unmount();
				}
			}
		}
	);

	// A desktop scrollbar takes about 17px from the page without changing the media query width.
	it.each([
		['signed in', player, 1280],
		['admin', admin, 1440]
	] as const)(
		'leaves room for a scrollbar for %s players in every language',
		async (_name, profile, width) => {
			await page.viewport(width, 800);
			const found: string[] = [];
			for (const locale of LOCALES) {
				document.documentElement.dir = getTextDirection(locale);
				const screen = render(Harness, { locale, profile });
				await document.fonts.ready;
				const header = screen.container.querySelector('header')!;
				header.style.width = `${width - 17}px`;
				found.push(...headerProblems(header).map((problem) => `${locale}: ${problem}`));
				screen.unmount();
			}
			expect(found).toEqual([]);
		}
	);

	it('keeps the menu button and its aria-expanded state when collapsed', async () => {
		await page.viewport(1024, 800);
		const screen = render(Harness, { locale: 'en', profile: player });
		const button = screen.container.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
		const link = screen.container.querySelector('header nav a')!;

		expect(visible(link)).toBe(false);
		expect(button.getAttribute('aria-expanded')).toBe('false');
		button.click();
		await expect.poll(() => visible(link)).toBe(true);
		expect(button.getAttribute('aria-expanded')).toBe('true');
		// The button still comes before the links in focus order.
		expect(button.compareDocumentPosition(link)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});

	it('keeps the rank name readable by screen readers on phones', async () => {
		await page.viewport(320, 800);
		const screen = render(Harness, { locale: 'en', profile: player });

		await expect.element(screen.getByText('Platinum Strategist')).toBeInTheDocument();
	});
});

// Landing, sign-in, duel and share pages.
describe('public header layout', () => {
	it.each([320, 768, 960, 1000, 1024, 1050, 1099, 1100, 1280, 1440])(
		'stays on one row in every language at %ipx',
		async (width) => {
			await page.viewport(width, 800);
			const found: string[] = [];
			for (const locale of LOCALES) {
				document.documentElement.dir = getTextDirection(locale);
				const screen = render(PublicHarness, { locale });
				await document.fonts.ready;
				const header = screen.container.querySelector('header')!;
				// This header is 80px tall on narrow screens and 96px on wide ones.
				found.push(...headerProblems(header, 100).map((problem) => `${locale}: ${problem}`));
				// A label that breaks onto two lines does not change the header height.
				for (const link of [...header.querySelectorAll('nav a')].filter(visible)) {
					if (link.getBoundingClientRect().height > 60) {
						found.push(`${locale}: ${link.textContent?.trim()} wraps`);
					}
				}
				screen.unmount();
			}
			expect(found).toEqual([]);
		}
	);
});
