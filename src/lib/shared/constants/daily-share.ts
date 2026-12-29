/** UTC date of daily challenge #1. Never change it: shared numbers must stay stable. */
export const DAILY_NUMBER_EPOCH = '2026-09-22';

/** A correct answer is "fast" when it took at most this share of the question's time limit. */
export const DAILY_SHARE_FAST_RATIO = 0.5;

/** Tiles per line of the daily grid. */
export const DAILY_SHARE_TILES_PER_ROW = 5;

export type DailyShareTile = 'fast' | 'slow' | 'miss';

/** How each tile is drawn. The icon keeps the three apart without relying on colour. */
export const DAILY_SHARE_TILE_STYLES = {
	fast: { icon: 'bolt', fill: 'var(--color-success)', ink: 'var(--color-ink)' },
	slow: { icon: 'clock', fill: 'var(--color-primary)', ink: 'var(--color-ink)' },
	miss: { icon: 'cross', fill: 'var(--color-ink)', ink: 'var(--color-surface)' }
} as const;
