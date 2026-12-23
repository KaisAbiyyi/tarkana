/**
 * The daily snapshot is stored once, in English, for every player. This rebuilds that text in the
 * viewer's language at presentation time: the stored sentence is read back against the English
 * message template it was made from, and the same template is filled in the viewer's language.
 * Anything that does not match a template exactly is shown as stored. Nothing here needs the
 * daily seed, and stored values (choices, answers, order) are never changed.
 */
import { DEFAULT_LOCALE, resolveLocale, translate, type Locale, type MessageKey } from '$lib/i18n';
import type { QuestionType } from '$lib/shared/constants/challenge';
import { isVisualSymbolToken, labelSymbolToken } from '$lib/shared/presentation/symbols';

type Templates = { prompts: MessageKey[]; explanations: MessageKey[] };

const TEMPLATES: Record<QuestionType, Templates> = {
	number_sequence: {
		prompts: ['question.nextNumber'],
		explanations: [
			'explain.arithmetic',
			'explain.geometric',
			'explain.square',
			'explain.squareStep',
			'explain.cube',
			'explain.fibonacci',
			'explain.alternating',
			'explain.alternatingMultiplyAdd',
			'explain.increasing',
			'explain.increasingStep'
		]
	},
	symbol_pattern: {
		prompts: ['question.nextSymbolSequence'],
		explanations: [
			'explain.rotation',
			'explain.rotationStep',
			'explain.symbolAlternate',
			'explain.symbolAlternate3',
			'explain.cycle',
			'explain.cycleCount',
			'explain.shapeOrder',
			'explain.growing',
			'explain.mirrored'
		]
	},
	mini_deduction: {
		prompts: [
			'deduction.comparisonPrompt',
			'deduction.comparisonPrompt4',
			'deduction.orderPrompt',
			'deduction.orderPrompt4',
			'deduction.eliminationPrompt',
			'deduction.eliminationPrompt4',
			'deduction.truthPrompt',
			'deduction.truthPrompt3',
			'deduction.positionPrompt',
			'deduction.positionPrompt4'
		],
		explanations: [
			'deduction.comparisonExplain',
			'deduction.comparisonExplain4',
			'deduction.orderExplain',
			'deduction.orderExplain4',
			'deduction.eliminationExplain',
			'deduction.eliminationExplain4',
			'deduction.truthExplain',
			'deduction.truthExplain3',
			'deduction.positionExplain',
			'deduction.positionExplain4'
		]
	},
	memory_pattern: {
		prompts: [
			'memory.symbolPrompt',
			'memory.positionPrompt',
			'memory.exactPrompt',
			'memory.missingPrompt',
			'memory.reversePrompt'
		],
		explanations: [
			'memory.symbolExplain',
			'memory.positionExplain',
			'memory.exactExplain',
			'memory.missingExplain',
			'memory.reverseExplain'
		]
	}
};

const PEOPLE = ['Ari', 'Bima', 'Citra', 'Deni', 'Eka', 'Fara'];
const OBJECT_KEYS = [
	'object.redCube',
	'object.blueCube',
	'object.greenCube',
	'object.yellowCube'
] as const;
const SHAPES = [
	'circle',
	'square',
	'triangle',
	'diamond',
	'star',
	'hex',
	'pentagon',
	'octagon'
] as const;
const SYMBOL_TOKENS = [
	...SHAPES,
	'triangle-up',
	'triangle-right',
	'triangle-down',
	'triangle-left'
];
/** Deduction choices that are words rather than names. */
const CHOICE_KEYS: MessageKey[] = [
	...OBJECT_KEYS,
	'deduction.both',
	'deduction.neither',
	'arena.cannotDetermine'
];

const english = (key: MessageKey) => translate(DEFAULT_LOCALE, key);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SHAPE_BY_LABEL = new Map<string, string>(
	SHAPES.map((shape) => [labelSymbolToken(shape, DEFAULT_LOCALE), shape])
);
const OBJECT_BY_NAME = new Map<string, MessageKey>(OBJECT_KEYS.map((key) => [english(key), key]));

// Only values a generator can put into a template, so a sentence can be read in one way only.
const TERM = [
	'-?\\d+',
	'\\?',
	...[...PEOPLE, ...OBJECT_BY_NAME.keys(), ...SHAPE_BY_LABEL.keys()].map(escape),
	...[...SYMBOL_TOKENS].sort((a, b) => b.length - a.length).map(escape)
].join('|');
const SEQUENCE = `(?:${TERM})(?:(?: > | \\| |, )(?:${TERM}))*`;

function localizeValue(name: string, value: string, locale: Locale): string {
	if (name === 'sequence') {
		// Raw tokens and numbers stay as they are: the arena draws the tokens as shapes.
		return value
			.split(/( > | \| |, )/)
			.map((part) => {
				const shape = SHAPE_BY_LABEL.get(part);
				return shape ? labelSymbolToken(shape, locale) : part;
			})
			.join('');
	}

	const objectKey = OBJECT_BY_NAME.get(value);
	if (objectKey) return translate(locale, objectKey);
	const shape = SHAPE_BY_LABEL.get(value) ?? (isVisualSymbolToken(value) ? value : undefined);
	return shape ? labelSymbolToken(shape, locale) : value;
}

/** `text` in `locale` if it is exactly one of the English templates, otherwise unchanged. */
function localizeText(text: string, keys: MessageKey[], locale: Locale): string {
	for (const key of keys) {
		const names: string[] = [];
		const source = english(key)
			.split(/\{(\w+)\}/)
			.map((part, index) => {
				if (index % 2 === 0) return escape(part);
				const seen = names.indexOf(part);
				if (seen >= 0) return `\\${seen + 1}`;
				names.push(part);
				return `(${part === 'sequence' ? SEQUENCE : TERM})`;
			})
			.join('');
		const match = new RegExp(`^${source}$`, 'u').exec(text);
		if (!match) continue;

		return translate(
			locale,
			key,
			Object.fromEntries(
				names.map((name, index) => [name, localizeValue(name, match[index + 1]!, locale)])
			)
		);
	}
	return text;
}

function labelChoice(choice: string, locale: Locale): string {
	const key = CHOICE_KEYS.find((candidate) => english(candidate) === choice);
	return key ? translate(locale, key) : choice;
}

/** Applies the daily localization to daily sessions; other sessions are already in one language. */
export function presentSessionQuestion<T extends Parameters<typeof localizeDailyQuestion>[0]>(
	question: T,
	challengeType: string,
	locale: unknown
): T & { choiceLabels?: string[] } {
	return challengeType === 'daily'
		? localizeDailyQuestion(question, resolveLocale(locale))
		: question;
}

/**
 * A daily question as the viewer should read it. `choices` keeps the stored values, which are what
 * the client submits and what is scored; `choiceLabels` (same order) is only for display.
 */
export function localizeDailyQuestion<
	T extends {
		questionType: QuestionType;
		prompt: string;
		choices: string[];
		explanation?: string;
	}
>(question: T, locale: Locale): T & { choiceLabels?: string[] } {
	if (locale === DEFAULT_LOCALE) return question;

	const { prompts, explanations } = TEMPLATES[question.questionType];
	const localized: T & { choiceLabels?: string[] } = {
		...question,
		prompt: localizeText(question.prompt, prompts, locale)
	};
	if (question.explanation !== undefined) {
		localized.explanation = localizeText(question.explanation, explanations, locale);
	}
	if (question.questionType === 'mini_deduction') {
		localized.choiceLabels = question.choices.map((choice) => labelChoice(choice, locale));
	}
	return localized;
}
