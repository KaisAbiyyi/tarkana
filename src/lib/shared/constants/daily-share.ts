/** UTC date of daily challenge #1. Never change it: shared numbers must stay stable. */
export const DAILY_NUMBER_EPOCH = '2026-09-22';

/** A correct answer is "fast" when it took at most this share of the question's time limit. */
export const DAILY_SHARE_FAST_RATIO = 0.5;

/** Tiles per line of the shared grid. */
export const DAILY_SHARE_TILES_PER_ROW = 5;

export const DAILY_SHARE_TILES = { fast: '🟩', slow: '🟨', miss: '⬛' } as const;

export type DailyShareTile = keyof typeof DAILY_SHARE_TILES;
