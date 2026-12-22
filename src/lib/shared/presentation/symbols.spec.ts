import { describe, expect, it } from 'vitest';
import {
	isVisualSymbolToken,
	labelSymbolToken,
	localizeSymbolExplanation,
	parseSymbolPrompt
} from './symbols';
import { LOCALES, translate } from '$lib/i18n';

describe('symbol presentation', () => {
	it('parses a generated symbol prompt into instruction and stable tokens', () => {
		expect(
			parseSymbolPrompt('Find the next symbol: triangle-left | triangle-up | triangle-right | ?')
		).toEqual({
			instruction: 'Find the next symbol',
			tokens: ['triangle-left', 'triangle-up', 'triangle-right', '?']
		});
	});

	it('rejects malformed and ordinary prompts', () => {
		expect(parseSymbolPrompt('Find the next symbol: triangle-left || ?')).toBeNull();
		expect(parseSymbolPrompt('Find the next number: 2, 4, 6, ?')).toBeNull();
	});

	it('identifies supported visual tokens', () => {
		expect(isVisualSymbolToken('triangle-down')).toBe(true);
		expect(isVisualSymbolToken('circle')).toBe(true);
		expect(isVisualSymbolToken('star')).toBe(true);
		expect(isVisualSymbolToken('triangle')).toBe(true);
		expect(isVisualSymbolToken('hexagon-blue')).toBe(false);
	});

	it('provides readable labels for known and unknown tokens', () => {
		expect(labelSymbolToken('triangle-left')).toBe('Triangle facing left');
		expect(labelSymbolToken('hexagon-blue')).toBe('Hexagon blue');
		expect(labelSymbolToken('?')).toBe('Unknown symbol');
	});
});

describe('stored symbol prompts and explanations', () => {
	const tokens = ['circle', 'triangle-up', 'hex'];

	it.each(LOCALES)('reads the prompt stored in %s', (locale) => {
		const prompt = translate(locale, 'question.nextSymbolSequence', {
			sequence: `${tokens.join(' | ')} | ?`
		});

		expect(parseSymbolPrompt(prompt, 'id')).toEqual({
			instruction: translate('id', 'question.nextSymbol'),
			tokens: [...tokens, '?']
		});
	});

	it.each(LOCALES)('re-labels the alternating explanations stored in %s', (locale) => {
		const two = translate(locale, 'explain.symbolAlternate', {
			first: 'hex',
			second: 'triangle-left'
		});
		const three = translate(locale, 'explain.symbolAlternate3', {
			first: 'star',
			second: 'circle',
			third: 'triangle-down'
		});

		expect(localizeSymbolExplanation(two, 'id')).toBe(
			translate('id', 'explain.symbolAlternate', {
				first: labelSymbolToken('hex', 'id'),
				second: labelSymbolToken('triangle-left', 'id')
			})
		);
		expect(localizeSymbolExplanation(three, 'en')).toBe(
			'Alternating symbols: Star, Circle, and Triangle facing down repeat in turn.'
		);
	});

	it('leaves any other explanation as stored', () => {
		const text = translate('en', 'explain.mirrored');
		expect(localizeSymbolExplanation(text, 'id')).toBe(text);
	});
});
