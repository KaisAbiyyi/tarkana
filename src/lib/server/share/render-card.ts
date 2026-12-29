import { Resvg } from '@resvg/resvg-js';
import {
	DAILY_SHARE_TILE_STYLES,
	DAILY_SHARE_TILES_PER_ROW,
	type DailyShareTile
} from '$lib/shared/constants/daily-share';
import { ICON_PATHS, type IconName } from '$lib/shared/constants/icons';
import type { PublicShareResultDto } from './share-service';

function escapeXml(unsafe: string): string {
	return unsafe
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function icon(name: IconName, x: number, y: number, size: number, color: string): string {
	return `<path d="${ICON_PATHS[name]}" transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`;
}

// The card is rendered outside the browser, so the design tokens are spelled out here.
const TILE_COLORS = {
	'var(--color-success)': '#54d66a',
	'var(--color-primary)': '#ffcf24',
	'var(--color-ink)': '#17120d',
	'var(--color-surface)': '#ffffff'
} as const;

function dailyTile(tile: DailyShareTile, x: number, y: number, size: number): string {
	const style = DAILY_SHARE_TILE_STYLES[tile];
	const inset = size / 4;
	return `<g data-tile="${tile}" transform="translate(${x} ${y})">
		<rect width="${size}" height="${size}" fill="${TILE_COLORS[style.fill]}" stroke="#17120d" stroke-width="${size > 40 ? 5 : 3}" />
		${icon(style.icon, inset, inset, size / 2, TILE_COLORS[style.ink])}
	</g>`;
}

const FONT = 'system-ui, -apple-system, sans-serif';

function renderDailyCardSvg(
	share: PublicShareResultDto,
	daily: NonNullable<PublicShareResultDto['daily']>,
	host: string
): string {
	const size = 104;
	const step = size + 14;
	const tiles = daily.tiles
		.map((tile, i) =>
			dailyTile(
				tile,
				64 + (i % DAILY_SHARE_TILES_PER_ROW) * step,
				210 + Math.floor(i / DAILY_SHARE_TILES_PER_ROW) * step,
				size
			)
		)
		.join('');
	const legend = (
		[
			['fast', 'Fast'],
			['slow', 'Slower'],
			['miss', 'Missed']
		] as const
	)
		.map(
			([tile, label], i) =>
				`${dailyTile(tile, 64 + i * 170, 458, 32)}<text x="${108 + i * 170}" y="482" font-family="${FONT}" font-weight="800" font-size="20" fill="#17120d">${label}</text>`
		)
		.join('');
	const correct = daily.tiles.filter((tile) => tile !== 'miss').length;

	return `
<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
	<rect width="1200" height="630" fill="#fff8ea" />
	<rect x="24" y="24" width="1152" height="582" fill="#fffdfa" stroke="#17120d" stroke-width="5" />
	<rect x="64" y="60" width="180" height="46" fill="#ffcf24" stroke="#17120d" stroke-width="3" />
	<text x="154" y="91" font-family="${FONT}" font-weight="900" font-size="22" fill="#17120d" text-anchor="middle" letter-spacing="2">TARKANA</text>
	<text x="268" y="91" font-family="${FONT}" font-weight="800" font-size="20" fill="#78716c">${escapeXml(share.challengeDate ?? '')}</text>
	<text x="64" y="170" font-family="${FONT}" font-weight="900" font-size="46" fill="#17120d">DAILY #${daily.number}</text>
	${tiles}
	${legend}
	<rect x="736" y="218" width="392" height="222" fill="#17120d" />
	<rect x="728" y="210" width="392" height="222" fill="#ffcf24" stroke="#17120d" stroke-width="5" />
	<text x="924" y="330" font-family="${FONT}" font-weight="900" font-size="96" fill="#17120d" text-anchor="middle">${correct}/${daily.tiles.length}</text>
	<text x="924" y="392" font-family="${FONT}" font-weight="900" font-size="30" fill="#17120d" text-anchor="middle">${share.totalScore} PTS</text>
	<rect x="64" y="520" width="1064" height="54" fill="#17120d" />
	<text x="596" y="554" font-family="${FONT}" font-weight="900" font-size="18" fill="#ffcf24" text-anchor="middle" letter-spacing="1.5">CAN YOU BEAT THIS SCORE? • PLAY NOW AT ${host}</text>
</svg>`.trim();
}

export function renderShareCardSvg(share: PublicShareResultDto, appOrigin?: string): string {
	const isDaily = share.challengeType === 'daily';
	const typeUpper = (share.challengeType ?? 'standard').toUpperCase();
	const title = isDaily
		? `DAILY CHALLENGE • ${escapeXml(share.challengeDate ?? '')}`
		: `${typeUpper} LOGIC CHALLENGE`;
	const displayName = escapeXml(share.displayName);
	const scoreText = `${share.totalScore}`;
	const accuracyText = `${Math.round(share.accuracy)}%`;
	const timeText = `${share.totalTimeSeconds}s`;
	const rankText = escapeXml(share.logicRank);

	const host = (() => {
		try {
			if (appOrigin) return new URL(appOrigin).host.toUpperCase();
		} catch {
			/* ignore */
		}
		return 'TARKANA.APP';
	})();

	if (share.daily) return renderDailyCardSvg(share, share.daily, escapeXml(host));

	// Generate question tiles (max 10 displayed)
	const questionsToDisplay = share.questions.slice(0, 10);
	const tileWidth = 56;
	const tileGap = 16;
	const startX = 80;

	const tilesSvg = questionsToDisplay
		.map((q, idx) => {
			const x = startX + idx * (tileWidth + tileGap);
			const y = 430;
			const bg = q.isCorrect ? '#22c55e' : '#ef4444';
			return `
				<g transform="translate(${x}, ${y})">
					<rect width="${tileWidth}" height="${tileWidth}" rx="4" fill="#1c1917" x="4" y="4" />
					<rect width="${tileWidth}" height="${tileWidth}" rx="4" fill="${bg}" stroke="#1c1917" stroke-width="3" />
					${icon(q.isCorrect ? 'check' : 'cross', 12, 12, 32, '#ffffff')}
				</g>
			`;
		})
		.join('\n');

	return `
<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
	<!-- Background -->
	<rect width="1200" height="630" fill="#fff8ea" />

	<!-- Outer Border Frame -->
	<rect x="24" y="24" width="1152" height="582" rx="12" fill="#fffdfa" stroke="#1c1917" stroke-width="4" />

	<!-- Header Area -->
	<g transform="translate(60, 60)">
		<!-- Brand Pill -->
		<rect x="0" y="0" width="170" height="42" rx="4" fill="#f59e0b" stroke="#1c1917" stroke-width="3" />
		<text x="85" y="28" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="20" fill="#1c1917" text-anchor="middle" letter-spacing="2">TARKANA</text>

		<!-- Subtitle / Mode -->
		<text x="190" y="28" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="18" fill="#78716c" letter-spacing="1">${title}</text>
	</g>

	<!-- Player Title -->
	<g transform="translate(60, 135)">
		<text x="0" y="32" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="36" fill="#1c1917">
			${displayName} completed the challenge!
		</text>
	</g>

	<!-- Stat Cards Row -->
	<!-- Score Card -->
	<g transform="translate(60, 200)">
		<rect x="6" y="6" width="330" height="170" rx="8" fill="#1c1917" />
		<rect x="0" y="0" width="330" height="170" rx="8" fill="#fde047" stroke="#1c1917" stroke-width="4" />
		<text x="24" y="44" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="15" fill="#1c1917" letter-spacing="1">REASONING SCORE</text>
		<text x="24" y="125" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="64" fill="#1c1917">${scoreText}</text>
		<text x="240" y="125" font-family="system-ui, -apple-system, sans-serif" font-weight="800" font-size="24" fill="#854d0e">PTS</text>
	</g>

	<!-- Accuracy & Speed Card -->
	<g transform="translate(425, 200)">
		<rect x="6" y="6" width="330" height="170" rx="8" fill="#1c1917" />
		<rect x="0" y="0" width="330" height="170" rx="8" fill="#ffffff" stroke="#1c1917" stroke-width="4" />
		<text x="24" y="44" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="15" fill="#78716c" letter-spacing="1">ACCURACY &amp; SPEED</text>
		<text x="24" y="115" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="46" fill="#1c1917">${accuracyText}</text>
		<text x="24" y="148" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="20" fill="#78716c">in ${timeText}</text>
	</g>

	<!-- Logic Rank Card -->
	<g transform="translate(790, 200)">
		<rect x="6" y="6" width="330" height="170" rx="8" fill="#1c1917" />
		<rect x="0" y="0" width="330" height="170" rx="8" fill="#ffffff" stroke="#1c1917" stroke-width="4" />
		<text x="24" y="44" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="15" fill="#78716c" letter-spacing="1">LOGIC RANK</text>
		<text x="24" y="115" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="34" fill="#2563eb">${rankText}</text>
		<text x="24" y="148" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="18" fill="#16a34a">${share.correctAnswers}/${share.totalQuestions} Solved</text>
	</g>

	<!-- Questions Label -->
	<text x="60" y="415" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="14" fill="#78716c" letter-spacing="1">QUESTIONS BREAKDOWN</text>

	<!-- Tiles Grid -->
	${tilesSvg}

	<!-- Footer Callout Bar -->
	<g transform="translate(60, 520)">
		<rect width="1060" height="50" rx="6" fill="#1c1917" />
		<text x="530" y="32" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="16" fill="#fde047" text-anchor="middle" letter-spacing="1.5">
			CAN YOU BEAT THIS SCORE? • PLAY NOW AT ${host}
		</text>
	</g>
</svg>
	`.trim();
}

export function renderShareCardPng(share: PublicShareResultDto, appOrigin?: string): Buffer {
	const svg = renderShareCardSvg(share, appOrigin);
	const resvg = new Resvg(svg, {
		fitTo: { mode: 'width', value: 1200 }
	});
	return resvg.render().asPng();
}
