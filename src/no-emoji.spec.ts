import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as messages from '$lib/i18n/messages';

// Tarkana never shows emoji: visuals are drawn (see primitives/Icon.svelte). Also banned are
// the symbols some phones render as emoji. Written as escapes so this file passes itself.
const EMOJI =
	/(?![\u00a9\u00ae\u2122])\p{Extended_Pictographic}|[\ufe0f\u20e3\u{1f1e6}-\u{1f1ff}\u2b1b\u2b1c\u2713\u2715\u2717\u2605\u2606\u25c6\u25cf\u25f7]/u;

const roots = ['src', 'supabase/templates'].map((dir) => join(process.cwd(), dir));

describe('no emoji', () => {
	it('in any source file', () => {
		const offenders = roots.flatMap((root) =>
			readdirSync(root, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile() && /\.(ts|js|svelte|css|html|json)$/.test(entry.name))
				.map((entry) => join(entry.parentPath, entry.name))
				.flatMap((path) =>
					readFileSync(path, 'utf8')
						.split('\n')
						.flatMap((line, index) =>
							EMOJI.test(line)
								? [`${relative(process.cwd(), path).replaceAll('\\', '/')}:${index + 1}`]
								: []
						)
				)
		);

		expect(offenders).toEqual([]);
	});

	// Catches emoji written as escapes, which the file scan cannot see.
	it('in any translated message', () => {
		expect(JSON.stringify(messages)).not.toMatch(EMOJI);
	});
});
