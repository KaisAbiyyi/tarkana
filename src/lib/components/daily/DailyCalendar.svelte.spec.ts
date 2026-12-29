import { page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { DailyCalendarMonthDto } from '$lib/shared/types/daily-calendar';
import DailyCalendar from './DailyCalendar.svelte';

const december: DailyCalendarMonthDto = {
	month: '2026-12',
	today: '2026-12-22',
	firstMonth: '2026-11',
	hasHistory: true,
	days: [
		{ date: '2026-12-01', status: 'completed', accuracy: 100 },
		{ date: '2026-12-02', status: 'completed', accuracy: 60 },
		{ date: '2026-12-03', status: 'completed', accuracy: 20 },
		{ date: '2026-12-04', status: 'freeze', accuracy: null },
		{ date: '2026-12-21', status: 'freeze_pending', accuracy: null }
	]
};

const november: DailyCalendarMonthDto = { ...december, month: '2026-11', days: [] };

const ok = (data: DailyCalendarMonthDto) => new Response(JSON.stringify({ ok: true, data }));

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
	const fetchMock = vi.fn(async (url: string) => handler(url));
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

const cell = (date: string) => document.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const previous = () => page.getByRole('button', { name: 'Previous month' });
const next = () => page.getByRole('button', { name: 'Next month' });

describe('DailyCalendar', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('shows a loading state until the month arrives', async () => {
		stubFetch(() => new Promise<Response>(() => {}));
		render(DailyCalendar);
		await expect.element(page.getByRole('status')).toHaveTextContent('Loading your history');
	});

	it('marks accuracy tiers and freezes with symbols and accessible text', async () => {
		stubFetch(() => ok(december));
		render(DailyCalendar);

		await expect.element(page.getByRole('grid', { name: 'December 2026' })).toBeInTheDocument();
		expect(
			['01', '02', '03', '04', '21'].map((day) => cell(`2026-12-${day}`).dataset.mark)
		).toEqual(['high', 'mid', 'low', 'freeze', 'freeze_pending']);
		expect(cell('2026-12-01').querySelector('[data-icon="star"]')).not.toBeNull();
		expect(cell('2026-12-01').textContent).toContain('100%');
		expect(cell('2026-12-01').textContent).toContain('Completed, 100% accuracy');
		expect(cell('2026-12-04').textContent).toContain('Freeze used');
		expect(cell('2026-12-21').textContent).toContain('not yet spent');
		expect(cell('2026-12-05').textContent).toContain('Not completed');
		expect(cell('2026-12-23').textContent).toContain('Upcoming');
		expect(cell('2026-12-22').getAttribute('aria-current')).toBe('date');
	});

	it('navigates months and blocks the future and the time before the first month', async () => {
		const fetchMock = stubFetch((url) => ok(url.endsWith('2026-11') ? november : december));
		render(DailyCalendar);

		await expect.element(next()).toHaveAttribute('aria-disabled', 'true');
		await previous().click({ force: true });
		await expect.element(page.getByRole('grid', { name: 'November 2026' })).toBeInTheDocument();
		await expect.element(page.getByText('No completed days in this month.')).toBeInTheDocument();
		await expect.element(previous()).toHaveAttribute('aria-disabled', 'true');
		await previous().click({ force: true });
		expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
			'/api/challenge/daily/calendar',
			'/api/challenge/daily/calendar?month=2026-11'
		]);
	});

	it('has a single tab stop and moves it with the arrow keys', async () => {
		stubFetch(() => ok(december));
		render(DailyCalendar);
		await expect.element(page.getByRole('grid')).toBeInTheDocument();

		expect(document.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
		cell('2026-12-22').focus();
		await userEvent.keyboard('{ArrowLeft}');
		expect(document.activeElement).toBe(cell('2026-12-21'));
		await userEvent.keyboard('{ArrowUp}');
		expect(document.activeElement).toBe(cell('2026-12-14'));
		await userEvent.keyboard('{Home}');
		expect(document.activeElement).toBe(cell('2026-12-14'));
		await userEvent.keyboard('{End}');
		expect(document.activeElement).toBe(cell('2026-12-20'));
		expect(cell('2026-12-20').tabIndex).toBe(0);
		expect(document.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
	});

	it('shows the empty state for a new player', async () => {
		stubFetch(() => ok({ ...december, firstMonth: '2026-12', hasHistory: false, days: [] }));
		render(DailyCalendar);
		await expect.element(page.getByText(/No completed dailies yet/)).toBeInTheDocument();
		await expect.element(previous()).toHaveAttribute('aria-disabled', 'true');
	});

	it('offers a retry after a failure, including a non-JSON response', async () => {
		let calls = 0;
		stubFetch(() =>
			++calls === 1 ? new Response('<html>502</html>', { status: 502 }) : ok(december)
		);
		render(DailyCalendar);

		await expect.element(page.getByRole('alert')).toHaveTextContent('could not be loaded');
		await page.getByRole('button', { name: 'Try again' }).click();
		await expect.element(page.getByRole('grid')).toBeInTheDocument();
	});

	it('ignores a stale response that resolves after a newer navigation', async () => {
		const october: DailyCalendarMonthDto = { ...november, month: '2026-10' };
		const history = { firstMonth: '2026-10' };
		let releaseNovember: (response: Response) => void = () => {};
		stubFetch((url) => {
			if (url.endsWith('2026-11')) {
				return new Promise<Response>((resolve) => (releaseNovember = resolve));
			}
			return ok({ ...(url.endsWith('2026-10') ? october : december), ...history });
		});
		render(DailyCalendar);
		await expect.element(page.getByRole('grid')).toBeInTheDocument();

		await previous().click();
		await previous().click();
		await expect.element(page.getByRole('grid', { name: 'October 2026' })).toBeInTheDocument();
		releaseNovember(ok({ ...november, ...history }));
		await new Promise((resolve) => setTimeout(resolve, 50));

		await expect.element(page.getByRole('grid', { name: 'October 2026' })).toBeInTheDocument();
	});
});
