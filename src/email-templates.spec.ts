import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const setup = read('docs/AUTH-EMAIL-SETUP.md');

const templates = {
	'confirm-signup':
		'{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&redirect_to={{ .RedirectTo }}',
	'reset-password': '{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery'
};

describe.each(Object.entries(templates))('%s email', (name, link) => {
	const html = read(`supabase/templates/${name}.html`);

	it('links the button and the fallback to the documented URL', () => {
		expect(setup).toContain(`href="${link}"`);
		expect([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])).toEqual([link, link]);
		expect(html).toContain(`>${link}</a>`);
	});

	it('uses only the variables Supabase provides here', () => {
		const actions = [...html.matchAll(/\{\{(.*?)\}\}/g)].map((match) => match[1].trim());

		expect(actions.filter((v) => !['.SiteURL', '.TokenHash', '.RedirectTo'].includes(v))).toEqual(
			[]
		);
	});

	it('has a logo that the app serves', () => {
		expect(html).toContain('src="{{ .SiteURL }}/email/logo.png"');
		expect(read('static/email/logo.png').length).toBeGreaterThan(0);
	});
});
