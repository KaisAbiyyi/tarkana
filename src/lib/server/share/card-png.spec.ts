import { describe, expect, it } from 'vitest';
import { CARD_FONT, cardName, renderCardPng } from './card-png';
import { renderShareCardSvg } from './render-card';
import { renderDuelCardSvg } from '$lib/server/duel/render-duel-card';
import type { PublicShareResultDto } from './share-service';

const share: PublicShareResultDto = {
	publicId: 'shr_test123456',
	displayName: 'LogicMaster',
	challengeType: 'daily',
	challengeDate: '2026-09-23',
	totalScore: 920,
	accuracy: 90,
	correctAnswers: 2,
	totalQuestions: 3,
	totalTimeSeconds: 45,
	averageTimeSeconds: 15,
	logicRank: 'Unranked',
	completedAt: new Date('2026-09-23T10:00:00Z'),
	questions: [{ orderIndex: 0, isCorrect: true }]
};

const cards = {
	round: renderShareCardSvg(share),
	daily: renderShareCardSvg({ ...share, daily: { number: 2, tiles: ['fast', 'slow', 'miss'] } }),
	duel: renderDuelCardSvg({
		creatorDisplayName: 'LogicMaster',
		sourceChallengeType: 'quick',
		totalQuestions: 5
	})
};

describe('card rendering without system fonts', () => {
	it.each(Object.entries(cards))(
		'draws every text of the %s card',
		(_, svg) => {
			const texts = svg.match(/<text\b[\s\S]*?<\/text>/g)!;
			const full = renderCardPng(svg);

			// Removing any one text must change the picture, or it was never drawn.
			for (const text of texts) {
				expect(text).toContain(`font-family="${CARD_FONT}"`);
				expect(renderCardPng(svg.replace(text, '')).equals(full), text).toBe(false);
			}
		},
		30000
	);
});

describe('cardName', () => {
	it('keeps what the font can draw and never returns an empty name', () => {
		expect(cardName('Zoë Привет')).toBe('Zoë Привет');
		expect(cardName('Ana \u{1f525} 王')).toBe('Ana');
		expect(cardName('王小明')).toBe('A player');
		expect(cardName('x'.repeat(60))).toBe(`${'x'.repeat(39)}…`);
	});
});
