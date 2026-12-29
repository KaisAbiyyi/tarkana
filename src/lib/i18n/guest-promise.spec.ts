import { describe, expect, it } from 'vitest';
import { translate } from './index';
import { LOCALES } from './locales';

describe('guest result promises', () => {
	// Claimed guest rounds are history only and never set a rating.
	it('never promises an official rating for claiming a guest result', () => {
		const official =
			/official|resmi|oficial|officiel|offiziell|官方|公式|공식|الرسمي|आधिकारिक|официальн/i;
		for (const locale of LOCALES) {
			expect(translate(locale, 'result.guestClaimPrompt'), locale).not.toMatch(official);
		}
	});

	it('promises only the saved result, not a rating, in the notice and the confirmation', () => {
		const rating =
			/rating|calificaci|classement|bewertung|classifica|积分|レーティング|레이팅|تقييم|रेटिंग|рейтинг/i;
		for (const locale of LOCALES) {
			for (const key of ['challenge.guestNotice', 'result.claimedSuccess'] as const) {
				expect(translate(locale, key), `${locale} ${key}`).not.toMatch(rating);
			}
		}
	});
});
