/**
 * Stored question text is in one language: English for the daily, the creator's language for a
 * duel. This rebuilds it in the viewer's language at presentation time: the stored sentence is read
 * back against the message template it was made from, and the same template is filled in the
 * viewer's language. Anything that does not match a template exactly is shown as stored. Nothing
 * here needs a generator seed, and stored values (choices, answers, order) are never changed.
 */
import {
	DEFAULT_LOCALE,
	LOCALES,
	resolveLocale,
	translate,
	type Locale,
	type MessageKey
} from '$lib/i18n';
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

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The values a generator can put into a template in one language. */
type Vocabulary = {
	shapeByLabel: Map<string, string>;
	objectByName: Map<string, MessageKey>;
	term: string;
	sequence: string;
};

function buildVocabulary(source: Locale): Vocabulary {
	const shapeByLabel = new Map<string, string>(
		SHAPES.map((shape) => [labelSymbolToken(shape, source), shape])
	);
	// Missing-element prompts stored before these two were translated use the English names.
	shapeByLabel.set('Pentagon', 'pentagon').set('Octagon', 'octagon');
	const objectByName = new Map<string, MessageKey>(
		OBJECT_KEYS.map((key) => [translate(source, key), key])
	);

	// Only known values, so a sentence can be read in one way only.
	const term = [
		'-?\\d+',
		'\\?',
		...[...PEOPLE, ...objectByName.keys(), ...shapeByLabel.keys()].map(escape),
		...[...SYMBOL_TOKENS].sort((a, b) => b.length - a.length).map(escape)
	].join('|');

	return {
		shapeByLabel,
		objectByName,
		term,
		sequence: `(?:${term})(?:(?: > | \\| |, )(?:${term}))*`
	};
}

const vocabularies = new Map(LOCALES.map((locale) => [locale, buildVocabulary(locale)]));

type Match = { key: MessageKey; values: [name: string, value: string][] };

/** How `text` was made, if it is exactly one of the templates in `source`. */
function matchTemplate(text: string, keys: MessageKey[], source: Locale): Match | null {
	const vocabulary = vocabularies.get(source)!;

	for (const key of keys) {
		const names: string[] = [];
		const pattern = translate(source, key)
			.split(/\{(\w+)\}/)
			.map((part, index) => {
				if (index % 2 === 0) return escape(part);
				const seen = names.indexOf(part);
				if (seen >= 0) return `\\${seen + 1}`;
				names.push(part);
				return `(${part === 'sequence' ? vocabulary.sequence : vocabulary.term})`;
			})
			.join('');
		const match = new RegExp(`^${pattern}$`, 'u').exec(text);
		if (match) return { key, values: names.map((name, index) => [name, match[index + 1]!]) };
	}
	return null;
}

/** The language `text` was stored in, or undefined if it matches no template in any of them. */
function detectLocale(text: string, keys: MessageKey[]): Locale | undefined {
	return LOCALES.find((source) => matchTemplate(text, keys, source));
}

function localizeValue(name: string, value: string, source: Locale, locale: Locale): string {
	const { shapeByLabel, objectByName } = vocabularies.get(source)!;

	if (name === 'sequence') {
		// Raw tokens and numbers stay as they are: the arena draws the tokens as shapes.
		return value
			.split(/( > | \| |, )/)
			.map((part) => {
				const shape = shapeByLabel.get(part);
				return shape ? labelSymbolToken(shape, locale) : part;
			})
			.join('');
	}

	const objectKey = objectByName.get(value);
	if (objectKey) return translate(locale, objectKey);
	const shape = shapeByLabel.get(value) ?? (isVisualSymbolToken(value) ? value : undefined);
	return shape ? labelSymbolToken(shape, locale) : value;
}

/** `text` in `locale` if it is exactly one of the `source` templates, otherwise unchanged. */
function localizeText(text: string, keys: MessageKey[], source: Locale, locale: Locale): string {
	const match = matchTemplate(text, keys, source);
	if (!match) return text;

	return translate(
		locale,
		match.key,
		Object.fromEntries(
			match.values.map(([name, value]) => [name, localizeValue(name, value, source, locale)])
		)
	);
}

function labelChoice(choice: string, source: Locale | undefined, locale: Locale): string {
	for (const candidate of source ? [source] : LOCALES) {
		const key = CHOICE_KEYS.find((item) => translate(candidate, item) === choice);
		if (key) return translate(locale, key);
	}
	return choice;
}

/**
 * Applies localization to the sessions whose stored text can differ from the viewer's language.
 * Other sessions were generated in the language of the player who started them.
 */
export function presentSessionQuestion<T extends Parameters<typeof localizeQuestion>[0]>(
	question: T,
	challengeType: string,
	locale: unknown
): T & { choiceLabels?: string[] } {
	if (challengeType === 'daily') {
		return localizeQuestion(question, resolveLocale(locale), DEFAULT_LOCALE);
	}
	if (challengeType === 'duel') return localizeQuestion(question, resolveLocale(locale));
	return question;
}

/**
 * A stored question as the viewer should read it. `choices` keeps the stored values, which are what
 * the client submits and what is scored; `choiceLabels` (same order) is only for display.
 * `storedLocale` is detected from the text when it is not known.
 */
export function localizeQuestion<
	T extends {
		questionType: QuestionType;
		prompt: string;
		choices: string[];
		explanation?: string;
	}
>(question: T, locale: Locale, storedLocale?: Locale): T & { choiceLabels?: string[] } {
	if (locale === storedLocale) return question;

	const { prompts, explanations } = TEMPLATES[question.questionType];
	const promptSource = storedLocale ?? detectLocale(question.prompt, prompts);
	if (promptSource === locale) return question;

	const localized: T & { choiceLabels?: string[] } = { ...question };
	if (promptSource) {
		localized.prompt = localizeText(question.prompt, prompts, promptSource, locale);
	}
	if (question.explanation !== undefined) {
		const source = storedLocale ?? detectLocale(question.explanation, explanations);
		if (source) {
			localized.explanation = localizeText(question.explanation, explanations, source, locale);
		}
	}
	if (question.questionType === 'mini_deduction') {
		localized.choiceLabels = question.choices.map((choice) =>
			labelChoice(choice, promptSource, locale)
		);
	}
	return localized;
}
