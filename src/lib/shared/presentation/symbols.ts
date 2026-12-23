const TRIANGLE_DIRECTIONS = ['up', 'right', 'down', 'left'] as const;
const SIMPLE_VISUAL_SYMBOLS = [
	'circle',
	'square',
	'triangle',
	'diamond',
	'star',
	'hex',
	'pentagon',
	'octagon'
] as const;

const SYMBOL_LABEL_KEYS: Record<SimpleVisualSymbol, MessageKey> = {
	circle: 'symbol.circle',
	square: 'symbol.square',
	triangle: 'symbol.triangle',
	diamond: 'symbol.diamond',
	star: 'symbol.star',
	hex: 'symbol.hex',
	pentagon: 'symbol.pentagon',
	octagon: 'symbol.octagon'
};

type TriangleDirection = (typeof TRIANGLE_DIRECTIONS)[number];
type TriangleToken = `triangle-${TriangleDirection}`;
type SimpleVisualSymbol = (typeof SIMPLE_VISUAL_SYMBOLS)[number];
export type VisualSymbolToken = TriangleToken | SimpleVisualSymbol;

export type SymbolPrompt = {
	instruction: string;
	tokens: string[];
};

export function parseSymbolPrompt(
	prompt: string,
	locale: Locale = DEFAULT_LOCALE
): SymbolPrompt | null {
	// Chinese and Japanese prompts are stored with a full-width colon.
	const match = /^[^:：]+[:：]\s*(.+)$/u.exec(prompt.trim());
	if (!match) {
		if (import.meta.env?.DEV)
			console.warn(`[I18N] Missing translation for symbol prompt: ${prompt}`);
		return null;
	}

	const tokens = match[1].split('|').map((token) => token.trim());
	if (tokens.length < 2 || tokens.some((token) => token.length === 0)) return null;

	return {
		instruction: translate(locale, 'question.nextSymbol'),
		tokens
	};
}

export function isVisualSymbolToken(token: string): token is VisualSymbolToken {
	if (SIMPLE_VISUAL_SYMBOLS.includes(token as SimpleVisualSymbol)) return true;
	if (!token.startsWith('triangle-')) return false;
	return TRIANGLE_DIRECTIONS.includes(token.slice('triangle-'.length) as TriangleDirection);
}

export function labelSymbolToken(token: string, locale: Locale = DEFAULT_LOCALE): string {
	if (token.startsWith('triangle-') && isVisualSymbolToken(token)) {
		const dirMap: Record<string, MessageKey> = {
			up: 'direction.up',
			right: 'direction.right',
			down: 'direction.down',
			left: 'direction.left'
		};
		const dir = token.slice('triangle-'.length);
		return translate(locale, 'symbol.facing', {
			shape: translate(locale, 'symbol.triangle'),
			direction: dirMap[dir] ? translate(locale, dirMap[dir]) : dir
		});
	}
	if (token === '?') return translate(locale, 'symbol.unknown');

	if (Object.hasOwn(SYMBOL_LABEL_KEYS, token)) {
		return translate(locale, SYMBOL_LABEL_KEYS[token as SimpleVisualSymbol]);
	}

	const words = token.replaceAll(/[-_]+/g, ' ').trim();
	return words.length === 0
		? translate(locale, 'symbol.generic')
		: words.charAt(0).toUpperCase() + words.slice(1);
}

/** Tokens of a `a > b > c` choice, or null unless every part can be drawn. */
export function parseSymbolSequence(choice: string): VisualSymbolToken[] | null {
	const tokens = choice.split(' > ');
	return tokens.length > 1 && tokens.every(isVisualSymbolToken) ? tokens : null;
}

export type MissingElementPrompt = {
	before: string;
	/** Drawable tokens, with '?' at the hidden position. */
	tokens: string[];
	after: string;
};

/**
 * Reads the sequence out of a stored missing-element prompt, using only the prompt text.
 * Returns null (show the text as stored) unless the whole prompt matches this locale.
 */
export function parseMissingElementPrompt(
	prompt: string,
	locale: Locale = DEFAULT_LOCALE
): MissingElementPrompt | null {
	const marker = '\u0000';
	const [before, after] = translate(locale, 'memory.missingPrompt', { sequence: marker }).split(
		marker
	) as [string, string];
	if (!prompt.startsWith(before) || !prompt.endsWith(after)) return null;

	const byLabel = new Map<string, string>([['?', '?']]);
	for (const token of SIMPLE_VISUAL_SYMBOLS) byLabel.set(labelSymbolToken(token, locale), token);
	// Prompts stored before these two had translations carry the English name in every locale.
	byLabel.set('Pentagon', 'pentagon').set('Octagon', 'octagon');

	const tokens = prompt
		.slice(before.length, prompt.length - after.length)
		.split(' > ')
		.map((label) => byLabel.get(label));
	if (tokens.length < 2 || tokens.filter((token) => token === '?').length !== 1) return null;
	if (tokens.some((token) => token === undefined)) return null;

	return {
		before: before.trim(),
		tokens: tokens as string[],
		// The sentence punctuation that followed the sequence would otherwise start the next line.
		after: after.replace(/^[\s.。।]+/u, '')
	};
}

const ALTERNATING_KEYS = ['explain.symbolAlternate', 'explain.symbolAlternate3'] as const;

/**
 * The alternating-symbol explanations are stored with raw shape tokens in them. Rebuilds one in
 * the viewer's language, or returns the text as stored if it is not exactly one of those.
 */
export function localizeSymbolExplanation(
	explanation: string,
	locale: Locale = DEFAULT_LOCALE
): string {
	for (const key of ALTERNATING_KEYS) {
		for (const stored of LOCALES) {
			const names: string[] = [];
			const source = translate(stored, key)
				.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
				.replace(/\{(\w+)\}/g, (_, name: string) => {
					names.push(name);
					return '([a-z]+(?:-[a-z]+)?)';
				});
			const match = new RegExp(`^${source}$`, 'u').exec(explanation);
			if (!match || !match.slice(1).every(isVisualSymbolToken)) continue;

			const params = Object.fromEntries(
				names.map((name, index) => [name, labelSymbolToken(match[index + 1]!, locale)])
			);
			return translate(locale, key, params);
		}
	}
	return explanation;
}

export function symbolRotation(token: string): number {
	if (!token.startsWith('triangle-') || !isVisualSymbolToken(token)) return 0;
	const direction = token.slice('triangle-'.length) as TriangleDirection;
	return {
		up: 0,
		right: 90,
		down: 180,
		left: 270
	}[direction];
}
import { DEFAULT_LOCALE, LOCALES, translate, type Locale, type MessageKey } from '$lib/i18n';
