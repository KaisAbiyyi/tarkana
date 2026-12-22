import { page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ResumeSessionDialog from './ResumeSessionDialog.svelte';

const button = (name: string) => page.getByRole('button', { name, exact: true });
const forfeit = () => button('Forfeit today’s daily');
const confirmForfeit = () => button('Yes, forfeit it');

function setup(isDaily: boolean, response: () => Promise<Response> | Response = ok) {
	const fetchMock = vi.fn(async () => response());
	vi.stubGlobal('fetch', fetchMock);
	const onresume = vi.fn();
	const onabandoned = vi.fn();
	render(ResumeSessionDialog, { sessionId: 'session-1', isDaily, onresume, onabandoned });
	return { fetchMock, onresume, onabandoned };
}

const ok = () => new Response(JSON.stringify({ success: true }));

describe('ResumeSessionDialog', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('warns that discarding a daily uses up the only attempt', async () => {
		const { fetchMock } = setup(true);

		const dialog = page.getByRole('dialog', { name: 'Today’s Daily Challenge' });
		await expect.element(dialog).toHaveAccessibleDescription(/only attempt for today/);
		await expect.element(dialog).toHaveAccessibleDescription(/after 00:00 UTC/);
		await expect.element(dialog).toHaveAccessibleDescription(/streak may be affected/);
		await expect.element(button('Resume')).toHaveFocus();
		await expect.element(forfeit()).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: /start new/i })).not.toBeInTheDocument();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('sends nothing when the player goes back from the confirmation', async () => {
		const { fetchMock, onabandoned } = setup(true);

		await forfeit().click();
		await expect.element(button('Go back')).toHaveFocus();
		await button('Go back').click();

		await expect.element(button('Resume')).toHaveFocus();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(onabandoned).not.toHaveBeenCalled();
	});

	it('sends exactly one request after the explicit confirmation', async () => {
		let resolve!: (response: Response) => void;
		const { fetchMock, onabandoned } = setup(
			true,
			() => new Promise<Response>((done) => (resolve = done))
		);

		await forfeit().click();
		expect(fetchMock).not.toHaveBeenCalled();
		await confirmForfeit().click();
		await expect.element(confirmForfeit()).toBeDisabled();
		await expect.element(button('Go back')).toBeDisabled();
		await confirmForfeit().click({ force: true });
		resolve(ok());

		await vi.waitFor(() => expect(onabandoned).toHaveBeenCalledTimes(1));
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			'/api/challenge/abandon',
			expect.objectContaining({ method: 'POST', body: '{"sessionId":"session-1"}' })
		);
	});

	it('discards a non-daily session in one step', async () => {
		const { fetchMock, onabandoned } = setup(false);

		await expect
			.element(page.getByRole('dialog', { name: 'Unfinished session' }))
			.toBeInTheDocument();
		await button('Discard and start new').click();

		await vi.waitFor(() => expect(onabandoned).toHaveBeenCalledTimes(1));
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it.each([
		['a non-OK response', () => new Response('{}', { status: 400 })],
		['a network error', () => Promise.reject(new TypeError('offline'))]
	])('stays open with an error and allows a retry after %s', async (_name, failure) => {
		let fail = true;
		const { fetchMock, onabandoned } = setup(true, () => (fail ? failure() : ok()));

		await forfeit().click();
		await confirmForfeit().click();

		await expect.element(page.getByRole('alert')).toHaveTextContent('That didn’t go through');
		await expect.element(page.getByRole('dialog')).toBeInTheDocument();
		await expect.element(button('Go back')).toHaveFocus();
		expect(onabandoned).not.toHaveBeenCalled();

		fail = false;
		await confirmForfeit().click();
		await vi.waitFor(() => expect(onabandoned).toHaveBeenCalledTimes(1));
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('keeps focus inside and never discards on Escape', async () => {
		const { fetchMock, onresume, onabandoned } = setup(true);
		await expect.element(button('Resume')).toHaveFocus();

		await userEvent.keyboard('{Tab}');
		await expect.element(forfeit()).toHaveFocus();
		await userEvent.keyboard('{Tab}');
		await expect.element(button('Resume')).toHaveFocus();
		await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
		await expect.element(forfeit()).toHaveFocus();

		await userEvent.keyboard('{Enter}');
		await expect.element(button('Go back')).toHaveFocus();
		await userEvent.keyboard('{Escape}');
		await expect.element(button('Resume')).toHaveFocus();
		await userEvent.keyboard('{Escape}{Escape}');
		await expect.element(page.getByRole('dialog')).toBeInTheDocument();

		expect(fetchMock).not.toHaveBeenCalled();
		expect(onresume).not.toHaveBeenCalled();
		expect(onabandoned).not.toHaveBeenCalled();
	});
});
