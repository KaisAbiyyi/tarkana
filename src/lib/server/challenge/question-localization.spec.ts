import { describe, expect, it } from 'vitest';
import { LOCALES, translate } from '$lib/i18n';
import type { DifficultyBand } from '$lib/shared/constants/challenge';
import { localizeSymbolExplanation } from '$lib/shared/presentation/symbols';
import { getRuleInventory } from './generators/registry';
import { localizeQuestion, presentSessionQuestion } from './question-localization';

const DIFFICULTIES: DifficultyBand[] = ['easy', 'medium', 'hard'];
const SEEDS = Array.from({ length: 25 }, (_, index) => `localization-${index}`);
const OTHER_LOCALES = LOCALES.filter((locale) => locale !== 'en');

describe('question localization', () => {
	// The generators are the reference: for the same seed, the English question rebuilt in another
	// language must read exactly as if it had been generated in that language.
	it.each(getRuleInventory())(
		'matches what $ruleType generates in every language',
		({ ruleType, generator }) => {
			for (const difficulty of DIFFICULTIES) {
				for (const seed of SEEDS) {
					const input = { seed, difficulty, ruleType, timeLimitSeconds: 30 };
					const stored = generator({ ...input, locale: 'en' });
					const snapshot = structuredClone(stored);

					for (const locale of OTHER_LOCALES) {
						const native = generator({ ...input, locale });
						const shown = localizeQuestion(stored, locale, 'en');

						expect(shown.prompt).toBe(native.prompt);
						expect(shown.prompt).not.toBe(stored.prompt);
						// Generators store shape tokens in some explanations; the review names them.
						expect(shown.explanation).toBe(localizeSymbolExplanation(native.explanation, locale));
						expect(shown.explanation).not.toBe(stored.explanation);
						if (stored.questionType === 'mini_deduction') {
							expect(shown.choiceLabels).toEqual(native.choices);
						} else {
							expect(shown.choiceLabels).toBeUndefined();
						}

						// Values that are submitted and scored are the stored ones.
						expect(shown.choices).toEqual(snapshot.choices);
						expect(shown.correctAnswer).toBe(snapshot.correctAnswer);
					}
					expect(stored).toEqual(snapshot);
				}
			}
		}
	);

	// A duel stores the creator's language, which has to be recognised from the text itself.
	it.each(getRuleInventory())(
		'reads $ruleType stored in any language and shows it in any other',
		({ ruleType, generator }) => {
			for (const difficulty of DIFFICULTIES) {
				for (const seed of SEEDS.slice(0, 3)) {
					const input = { seed, difficulty, ruleType, timeLimitSeconds: 30 };

					for (const source of LOCALES) {
						const stored = generator({ ...input, locale: source });
						const snapshot = structuredClone(stored);

						for (const locale of LOCALES) {
							const native = generator({ ...input, locale });
							const shown = presentSessionQuestion(stored, 'duel', locale);

							expect(shown.prompt).toBe(native.prompt);
							if (locale === source) {
								expect(shown).toBe(stored);
								continue;
							}
							expect(shown.explanation).toBe(localizeSymbolExplanation(native.explanation, locale));
							expect(shown.choiceLabels).toEqual(
								stored.questionType === 'mini_deduction' ? native.choices : undefined
							);
							expect(shown.choices).toEqual(snapshot.choices);
							expect(shown.correctAnswer).toBe(snapshot.correctAnswer);
						}
						expect(stored).toEqual(snapshot);
					}
				}
			}
		},
		60_000
	);

	it('reads stored prompts that name a shape in English inside another language', () => {
		const stored = translate('id', 'memory.missingPrompt', { sequence: 'Pentagon > ? > Octagon' });

		const shown = localizeQuestion(
			{ questionType: 'memory_pattern', prompt: stored, choices: ['star'] },
			'es'
		);

		expect(shown.prompt).toBe(
			translate('es', 'memory.missingPrompt', {
				sequence: `${translate('es', 'symbol.pentagon')} > ? > ${translate('es', 'symbol.octagon')}`
			})
		);
	});

	it('only localizes daily and duel sessions', () => {
		const question = {
			questionType: 'number_sequence' as const,
			prompt: translate('id', 'question.nextNumber', { sequence: '1, 2, ?' }),
			choices: ['3']
		};

		for (const challengeType of ['quick', 'standard', 'long']) {
			expect(presentSessionQuestion(question, challengeType, 'ja')).toBe(question);
		}
	});

	it('leaves English untouched', () => {
		const question = {
			questionType: 'number_sequence' as const,
			prompt: translate('en', 'question.nextNumber', { sequence: '1, 2, ?' }),
			choices: ['3']
		};

		expect(localizeQuestion(question, 'en', 'en')).toBe(question);
	});

	it.each([
		'A prompt written before the current templates.',
		'Find the next number: 1, 2, ? (bonus)',
		'Zed solved more puzzles than Ari. Ari solved more than Bima. Who solved the most?'
	])('shows unrecognised text as stored: %s', (text) => {
		for (const questionType of ['number_sequence', 'mini_deduction'] as const) {
			const shown = localizeQuestion(
				{ questionType, prompt: text, explanation: text, choices: ['Ari', 'Zed'] },
				'id'
			);

			expect(shown.prompt).toBe(text);
			expect(shown.explanation).toBe(text);
			expect(shown.choices).toEqual(['Ari', 'Zed']);
		}
	});
});
