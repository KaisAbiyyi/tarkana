/**
 * PNG rendering for the public cards. Vercel's functions have no system fonts, so resvg is
 * given one font of our own and nothing else: the output is the same on every machine.
 */
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
// Inlined into the server bundle, so deployment needs no file tracing. Licence: ./fonts.
import fontData from './fonts/DejaVuSans-Bold.ttf?inline';

/** Use this as the font-family of every text in a card. */
export const CARD_FONT = 'DejaVu Sans';

let fontPath: string | undefined;

/** resvg-js only reads fonts from disk. */
function fontFile(): string {
	if (fontPath && existsSync(fontPath)) return fontPath;
	const bytes = Buffer.from(fontData.slice(fontData.indexOf(',') + 1), 'base64');
	const path = join(tmpdir(), `tarkana-card-font-${bytes.length}.ttf`);
	if (!existsSync(path)) {
		// Written aside first, so a concurrent render never reads half a font.
		const partial = `${path}.${process.pid}`;
		writeFileSync(partial, bytes);
		renameSync(partial, path);
	}
	return (fontPath = path);
}

/**
 * User-supplied text for a card. Characters outside the scripts the font covers (CJK,
 * Devanagari, Hangul, emoji and so on) are left out instead of drawing as empty boxes.
 */
export function cardName(name: string, fallback = 'A player'): string {
	const kept = Array.from(
		name.replace(/[^\u0020-\u007e\u00a0-\u024f\u0370-\u03ff\u0400-\u045f\u0600-\u06ff]/gu, '')
	)
		.join('')
		.replace(/\s+/g, ' ')
		.trim();
	if (!kept) return fallback;
	return kept.length > 40 ? `${kept.slice(0, 39)}…` : kept;
}

export function renderCardPng(svg: string): Buffer {
	return new Resvg(svg, {
		fitTo: { mode: 'width', value: 1200 },
		font: { loadSystemFonts: false, fontFiles: [fontFile()], defaultFontFamily: CARD_FONT }
	})
		.render()
		.asPng();
}

/** Shrinks a one-line title that would run past the card. 0.72em is a wide average glyph. */
export function fitFontSize(text: string, size: number, maxWidth = 1070): number {
	return Math.min(size, Math.floor(maxWidth / (text.length * 0.72)));
}
