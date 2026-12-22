import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ChoiceList from './ChoiceList.svelte';
import MemoryPrompt from './MemoryPrompt.svelte';
import SymbolGlyph from './SymbolGlyph.svelte';
import { ALL_MEMORY_SYMBOLS } from '$lib/server/challenge/generators/memory-pattern-generator';
import { ALL_SHAPES } from '$lib/server/challenge/generators/symbol-pattern-generator';
import { createTranslator } from '$lib/i18n';

const drawnTokens = (container: Element) =>
	[...container.querySelectorAll('[data-token]')].map((item) => item.getAttribute('data-token'));

describe('memory shape rendering', () => {
	it('gives every generator shape its own drawing', async () => {
		const drawings = new Map<string, string>();
		for (const token of new Set([...ALL_MEMORY_SYMBOLS, ...ALL_SHAPES])) {
			const { container, unmount } = render(SymbolGlyph, { token });
			const svg = container.querySelector('svg')!;
			drawings.set(token, `${svg.getAttribute('style')}${svg.innerHTML}`);
			await unmount();
		}
		// A plain triangle is by design the same drawing as triangle-up.
		expect(drawings.get('triangle')).toBe(drawings.get('triangle-up'));
		drawings.delete('triangle');

		expect(new Set(drawings.values()).size).toBe(drawings.size);
	});

	it('draws a sequence choice in order and submits the original string', async () => {
		const onSelect = vi.fn();
		const choice = 'hex > octagon > pentagon > triangle > circle > star > square';
		const { container } = render(ChoiceList, {
			choices: [choice],
			selectedAnswer: '',
			questionType: 'memory_pattern',
			onSelect
		});

		expect(drawnTokens(container)).toEqual(choice.split(' > '));
		expect(container.querySelectorAll('svg')).toHaveLength(7);
		await page
			.getByRole('radio', {
				name: 'A. Hexagon, Octagon, Pentagon, Triangle, Circle, Star, Square'
			})
			.click();

		expect(onSelect).toHaveBeenCalledWith(choice);
	});

	it('names non-shape choices in words', async () => {
		render(ChoiceList, {
			choices: ['none of the above'],
			selectedAnswer: '',
			questionType: 'memory_pattern',
			onSelect: vi.fn()
		});

		await expect
			.element(page.getByRole('radio', { name: `A. ${createTranslator('en')('arena.noneAbove')}` }))
			.toBeInTheDocument();
	});

	it('draws the missing-element prompt with a "?" and no other shape for the gap', async () => {
		const prompt = createTranslator('en')('memory.missingPrompt', {
			sequence: 'Circle > ? > Octagon'
		});
		const { container } = render(MemoryPrompt, { prompt, questionType: 'memory_pattern' });

		expect(drawnTokens(container)).toEqual(['circle', '?', 'octagon']);
		expect(container.querySelectorAll('svg')).toHaveLength(2);
		expect(container.querySelector('[data-token="?"]')?.textContent?.trim()).toBe('?');
		await expect.element(page.getByText('Circle, Unknown symbol, Octagon')).toBeInTheDocument();
	});

	it('keeps the stored text when the prompt is in another locale', async () => {
		const prompt = createTranslator('id')('memory.missingPrompt', {
			sequence: 'Lingkaran > ? > Bintang'
		});
		const { container } = render(MemoryPrompt, { prompt, questionType: 'memory_pattern' });

		expect(container.querySelector('[data-token]')).toBeNull();
		await expect.element(page.getByText(prompt)).toBeInTheDocument();
	});
});
