import { page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ShareResultModal from './ShareResultModal.svelte';
import '../../../routes/layout.css';
import type { DailyShareDto } from '$lib/shared/types/share';

vi.mock('$lib/client/analytics', () => ({ analytics: { track: vi.fn() } }));

const daily: DailyShareDto = {
	text: 'Tarkana Daily #7 · 2/3 · Streak 4\nTop 40% so far today\nhttps://x/share/shr_abc',
	number: 7,
	tiles: ['fast', 'slow', 'miss'],
	streak: 4,
	percentile: 40
};

const props = {
	isOpen: true,
	onClose: () => {},
	sessionId: '11111111-1111-4111-8111-111111111111',
	publicId: 'shr_abc',
	shareUrl: 'https://x/share/shr_abc',
	totalScore: 300,
	accuracy: 66,
	totalTimeSeconds: 30,
	logicRank: 'Unranked',
	challengeType: 'daily' as const,
	challengeDate: '2026-09-28'
};

const reply = (data: unknown, ok = true) =>
	new Response(JSON.stringify(ok ? { ok, data } : { ok }), { status: ok ? 200 : 500 });

describe('ShareResultModal daily share', () => {
	afterEach(() => vi.restoreAllMocks());

	it('copies the server text and draws and describes the grid', async () => {
		vi.spyOn(window, 'fetch').mockResolvedValue(reply({ daily }));
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		render(ShareResultModal, props);

		const preview = page.getByRole('img', {
			name: 'Tarkana Daily #7. 2 of 3 correct: 1 fast, 1 slower, 1 missed. Streak: 4. Top 40% so far today.'
		});
		await expect.element(preview).toBeVisible();
		expect(
			[...preview.element().querySelectorAll('[data-tile]')].map((el) =>
				el.getAttribute('data-tile')
			)
		).toEqual(['fast', 'slow', 'miss']);

		await page.getByRole('button', { name: 'Copy Result Text' }).click();
		expect(writeText).toHaveBeenCalledWith(daily.text);
		await expect.element(page.getByRole('button', { name: 'Copied to Clipboard!' })).toBeVisible();
	});

	it('shows loading, then an error with a working retry', async () => {
		let release!: (response: Response) => void;
		vi.spyOn(window, 'fetch')
			.mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
			.mockResolvedValue(reply({ daily }));
		render(ShareResultModal, props);

		await expect.element(page.getByText('Preparing your daily grid…')).toBeVisible();
		release(reply(null, false));
		await expect
			.element(page.getByRole('alert'))
			.toHaveTextContent('Could not prepare your daily grid.');

		await page.getByRole('button', { name: 'Try again' }).click();
		await expect.element(page.getByTestId('daily-share-preview')).toBeVisible();
	});

	it('offers the text for manual copying when the clipboard is unavailable', async () => {
		vi.spyOn(window, 'fetch').mockResolvedValue(reply({ daily }));
		vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
		render(ShareResultModal, props);

		await page.getByRole('button', { name: 'Copy Result Text' }).click();

		await expect.element(page.getByRole('alert')).toHaveTextContent('Could not copy.');
		await expect.element(page.getByRole('textbox', { name: /summary/i })).toHaveValue(daily.text);
	});

	it('takes focus on opening and keeps Tab inside the dialog', async () => {
		vi.spyOn(window, 'fetch').mockResolvedValue(reply({ daily }));
		render(ShareResultModal, props);

		const close = page.getByRole('button', { name: 'Close share dialog' });
		await expect.element(close).toHaveFocus();
		await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
		expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull();
		await userEvent.keyboard('{Tab}');
		await expect.element(close).toHaveFocus();
	});

	it('shares the card image with the text when the browser supports files', async () => {
		vi.spyOn(window, 'fetch').mockImplementation(async (input) =>
			String(input).startsWith('/api/og/')
				? new Response(new Blob(['png'], { type: 'image/png' }))
				: reply({ daily })
		);
		const share = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'share', { value: share, configurable: true });
		Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
		render(ShareResultModal, props);

		await expect.element(page.getByTestId('daily-share-preview')).toBeVisible();
		await page.getByRole('button', { name: 'More Options' }).click();

		const [data] = share.mock.calls[0];
		expect(data.files[0].name).toBe('tarkana-shr_abc.png');
		expect(data.text).toBe(daily.text);
		expect(data.url).toBeUndefined();
		Reflect.deleteProperty(navigator, 'share');
		Reflect.deleteProperty(navigator, 'canShare');
	});

	it('keeps the plain summary for other rounds and unofficial dailies', async () => {
		const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(reply({ daily: null }));
		const standard = render(ShareResultModal, { ...props, challengeType: 'standard' });
		await expect.element(page.getByRole('textbox', { name: /summary/i })).toBeVisible();
		expect(fetch).not.toHaveBeenCalled();
		standard.unmount();

		render(ShareResultModal, props);
		await expect.element(page.getByRole('textbox', { name: /summary/i })).toBeVisible();
		expect(fetch).toHaveBeenCalledOnce();
	});
});
