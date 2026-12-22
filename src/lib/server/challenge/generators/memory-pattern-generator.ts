import { createChoices } from '$lib/server/challenge/choice-generator';
import { resolveDifficultyScore } from '$lib/server/challenge/difficulty-resolver';
import { createSeededRng } from '$lib/server/challenge/random/seeded-rng';
import { validateGeneratedQuestion } from '$lib/server/challenge/rule-validator';
import type { GeneratedQuestion, GenerateQuestionInput } from '$lib/server/challenge/types';
import { createTranslator, resolveLocale } from '$lib/i18n';
import { labelSymbolToken } from '$lib/shared/presentation/symbols';

export const MEMORY_PATTERN_RULES = [
	'symbol_recall',
	'position_recall',
	'sequence_recall',
	'missing_element_recall',
	'reverse_sequence_recall'
] as const;

export const ALL_MEMORY_SYMBOLS = [
	'circle',
	'square',
	'triangle',
	'diamond',
	'star',
	'hex',
	'pentagon',
	'octagon'
];

type MemoryRule = (typeof MEMORY_PATTERN_RULES)[number];

export function generateMemoryPatternQuestion(input: GenerateQuestionInput): GeneratedQuestion {
	if (!MEMORY_PATTERN_RULES.includes(input.ruleType as MemoryRule)) {
		throw new Error(`Unsupported memory pattern rule: ${input.ruleType}`);
	}

	const rng = createSeededRng(`${input.seed}:memory`);
	const locale = resolveLocale(input.locale);
	const t = createTranslator(locale);
	const challenge = buildMemoryChallenge(
		input.ruleType as MemoryRule,
		rng,
		t,
		locale,
		input.difficulty
	);
	const choices = createChoices({
		correctAnswer: challenge.answer,
		distractors: challenge.distractors,
		rng
	});

	return validateGeneratedQuestion({
		questionType: 'memory_pattern',
		prompt: challenge.prompt,
		choices,
		correctAnswer: challenge.answer,
		explanation: challenge.explanation,
		difficultyScore: resolveDifficultyScore({
			difficulty: input.difficulty,
			offset: rng.intBetween(0, 40)
		}),
		timeLimitSeconds: input.timeLimitSeconds,
		metadata: {
			ruleType: input.ruleType,
			memorize: challenge.memorize,
			revealSeconds: challenge.revealSeconds,
			difficulty: input.difficulty,
			...(challenge.targetIndex !== undefined ? { targetIndex: challenge.targetIndex } : {}),
			...(challenge.targetSymbol !== undefined ? { targetSymbol: challenge.targetSymbol } : {}),
			...(challenge.missingIndex !== undefined ? { missingIndex: challenge.missingIndex } : {})
		},
		generatedSeed: input.seed
	});
}

function buildMemoryChallenge(
	rule: MemoryRule,
	rng: ReturnType<typeof createSeededRng>,
	t: import('$lib/i18n').Translator,
	locale: import('$lib/i18n').Locale,
	difficulty: 'easy' | 'medium' | 'hard'
) {
	// Sequence length: 5 / 6 / 7
	const seqLength = difficulty === 'hard' ? 7 : difficulty === 'medium' ? 6 : 5;
	// Reveal time: 4 / 3 / 2
	const revealSeconds = difficulty === 'hard' ? 2 : difficulty === 'medium' ? 3 : 4;
	// Symbol pool: 4 / 6 / 8
	const poolSize = difficulty === 'hard' ? 8 : difficulty === 'medium' ? 6 : 4;

	const activePool = ALL_MEMORY_SYMBOLS.slice(0, poolSize);

	// Default sequence generation
	let sequence = Array.from({ length: seqLength }, () => rng.pick(activePool));

	// For position_recall, target must appear exactly once!
	if (rule === 'position_recall') {
		const target = rng.pick(activePool);
		const nonTargets = activePool.filter((s) => s !== target);

		// Ensure nonTargets are used for the rest
		sequence = Array.from({ length: seqLength }, () => rng.pick(nonTargets));
		// Inject target exactly once
		const targetIndex = rng.intBetween(0, seqLength - 1);
		sequence[targetIndex] = target;
	}

	switch (rule) {
		case 'symbol_recall': {
			const index = rng.intBetween(0, sequence.length - 1);
			return {
				memorize: sequence,
				revealSeconds,
				targetIndex: index,
				prompt: t('memory.symbolPrompt', { position: index + 1 }),
				answer: sequence[index] as string,
				distractors: activePool,
				explanation: t('memory.symbolExplain', {
					position: index + 1,
					symbol: labelSymbolToken(sequence[index] as string, locale)
				})
			};
		}
		case 'position_recall': {
			// Find the single instance of the target we ensured above
			const targetIndex = sequence.findIndex(
				(s, index, arr) => arr.indexOf(s) === arr.lastIndexOf(s)
			);
			// Fallback in case rng matched perfectly, which won't happen because we forced it
			const target = sequence[targetIndex !== -1 ? targetIndex : 0] as string;
			const finalIndex = sequence.indexOf(target);

			return {
				memorize: sequence,
				revealSeconds,
				targetIndex: finalIndex,
				targetSymbol: target,
				prompt: t('memory.positionPrompt', { symbol: labelSymbolToken(target, locale) }),
				answer: String(finalIndex + 1),
				distractors: Array.from({ length: seqLength }, (_, i) => String(i + 1)),
				explanation: t('memory.positionExplain', {
					symbol: labelSymbolToken(target, locale),
					position: finalIndex + 1
				})
			};
		}
		case 'sequence_recall': {
			const answer = sequence.join(' > ');
			return {
				memorize: sequence,
				revealSeconds,
				prompt: t('memory.exactPrompt'),
				answer,
				distractors: generateSequenceDistractors(answer, sequence, activePool, seqLength, rng),
				explanation: t('memory.exactExplain')
			};
		}
		case 'missing_element_recall': {
			const index = rng.intBetween(0, sequence.length - 1);
			return {
				memorize: sequence,
				revealSeconds,
				missingIndex: index,
				prompt: t('memory.missingPrompt', {
					sequence: sequence
						.map((value, valueIndex) =>
							valueIndex === index ? '?' : labelSymbolToken(value as string, locale)
						)
						.join(' > ')
				}),
				answer: sequence[index] as string,
				distractors: activePool,
				explanation: t('memory.missingExplain', {
					symbol: labelSymbolToken(sequence[index] as string, locale)
				})
			};
		}
		case 'reverse_sequence_recall': {
			const answer = [...sequence].reverse().join(' > ');
			return {
				memorize: sequence,
				revealSeconds,
				prompt: t('memory.reversePrompt'),
				answer,
				distractors: generateSequenceDistractors(answer, sequence, activePool, seqLength, rng),
				explanation: t('memory.reverseExplain')
			};
		}
	}
}

function generateSequenceDistractors(
	targetAnswer: string,
	baseSequence: string[],
	activePool: string[],
	seqLength: number,
	rng: ReturnType<typeof createSeededRng>,
	targetCount = 6
): string[] {
	const distractors = new Set<string>();

	// 1. Reversed sequence
	const rev = [...baseSequence].reverse().join(' > ');
	if (rev !== targetAnswer) distractors.add(rev);

	// 2. Transpositions (swap adjacent elements)
	for (let i = 0; i < baseSequence.length - 1; i++) {
		if (baseSequence[i] !== baseSequence[i + 1]) {
			const swapped = [...baseSequence];
			swapped[i] = baseSequence[i + 1]!;
			swapped[i + 1] = baseSequence[i]!;
			const str = swapped.join(' > ');
			if (str !== targetAnswer) distractors.add(str);
		}
	}

	// 3. Single symbol mutations (replace one position with a different symbol from activePool)
	for (let i = 0; i < baseSequence.length; i++) {
		for (const alt of activePool) {
			if (alt !== baseSequence[i]) {
				const mutated = [...baseSequence];
				mutated[i] = alt;
				const str = mutated.join(' > ');
				if (str !== targetAnswer) distractors.add(str);
				if (distractors.size >= targetCount + 4) break;
			}
		}
	}

	// 4. Random sequences of length seqLength from activePool
	for (let attempt = 0; attempt < 50 && distractors.size < targetCount; attempt++) {
		const randomSeq = Array.from({ length: seqLength }, () => rng.pick(activePool)).join(' > ');
		if (randomSeq !== targetAnswer) {
			distractors.add(randomSeq);
		}
	}

	return [...distractors];
}
