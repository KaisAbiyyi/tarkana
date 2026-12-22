import { describe, expect, it } from 'vitest';
import { LOCALES, createTranslator } from '$lib/i18n';
import {
	isVisualSymbolToken,
	labelSymbolToken,
	parseMissingElementPrompt
} from '$lib/shared/presentation/symbols';
import {
	ALL_MEMORY_SYMBOLS,
	MEMORY_PATTERN_RULES,
	generateMemoryPatternQuestion
} from './memory-pattern-generator';
import {
	ALL_SHAPES,
	SYMBOL_PATTERN_RULES,
	generateSymbolPatternQuestion
} from './symbol-pattern-generator';

const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
const SEEDS = Array.from({ length: 40 }, (_, index) => `glyph-coverage-${index}`);
const TOKENS = [...new Set([...ALL_MEMORY_SYMBOLS, ...ALL_SHAPES])];

describe('generator shape tokens', () => {
	it('draws and names every token the generators can produce', () => {
		const produced = new Set<string>(TOKENS);

		for (const seed of SEEDS) {
			for (const difficulty of DIFFICULTIES) {
				const input = { seed, difficulty, timeLimitSeconds: 30 };
				for (const ruleType of MEMORY_PATTERN_RULES) {
					const question = generateMemoryPatternQuestion({ ...input, ruleType });
					(question.metadata.memorize as string[]).forEach((token) => produced.add(token));
					// position_recall answers are position numbers, not shapes.
					if (ruleType !== 'position_recall') {
						question.choices.flatMap((c) => c.split(' > ')).forEach((t) => produced.add(t));
					}
				}
				for (const ruleType of SYMBOL_PATTERN_RULES) {
					const question = generateSymbolPatternQuestion({ ...input, ruleType });
					question.choices.forEach((token) => produced.add(token));
					(question.metadata.pattern as string[]).forEach((token) => produced.add(token));
				}
			}
		}

		expect([...produced].filter((token) => !isVisualSymbolToken(token))).toEqual([]);

		// An unlabelled token falls back to its capitalised id, which is never right in Russian.
		for (const token of produced) {
			expect(labelSymbolToken(token, 'ru'), token).not.toMatch(/[a-z]/i);
		}
	});

	it('reads every generated missing-element prompt back in every locale', () => {
		for (const locale of LOCALES) {
			for (const seed of SEEDS.slice(0, 10)) {
				for (const difficulty of DIFFICULTIES) {
					const question = generateMemoryPatternQuestion({
						seed,
						difficulty,
						locale,
						ruleType: 'missing_element_recall',
						timeLimitSeconds: 30
					});
					const missing = question.metadata.missingIndex as number;
					const expected = [...(question.metadata.memorize as string[])];
					expected[missing] = '?';

					expect(parseMissingElementPrompt(question.prompt, locale)?.tokens).toEqual(expected);
				}
			}
		}
	});

	it('reads prompts stored while pentagon and octagon had no translation', () => {
		const prompt = createTranslator('id')('memory.missingPrompt', {
			sequence: 'Pentagon > ? > Octagon'
		});

		expect(parseMissingElementPrompt(prompt, 'id')?.tokens).toEqual(['pentagon', '?', 'octagon']);
	});

	it('leaves a prompt it cannot read safely as text', () => {
		const t = createTranslator('id');
		const stored = t('memory.missingPrompt', { sequence: 'Lingkaran > ? > Bintang' });

		expect(parseMissingElementPrompt(stored, 'en')).toBeNull();
		for (const sequence of ['Lingkaran > ? > Kubus', 'Lingkaran > ? > ?', 'Lingkaran > Bintang']) {
			expect(parseMissingElementPrompt(t('memory.missingPrompt', { sequence }), 'id')).toBeNull();
		}
		expect(parseMissingElementPrompt(t('memory.exactPrompt'), 'id')).toBeNull();
	});
});
