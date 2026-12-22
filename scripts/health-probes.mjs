import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const MAX_BODY_BYTES = 4096;
const TIMEOUT_MS = 8000;
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const TARGETS = [
	{
		name: 'web',
		url: 'https://tarkana.vercel.app/api/health',
		requestIdHeader: 'x-request-id',
		requiresDatabase: true
	},
	{
		name: 'edge',
		url: 'https://nlhqorniufcdbyzuoqgq.supabase.co/functions/v1/health-check',
		requestIdHeader: 'sb-request-id',
		requiresDatabase: false
	}
];

async function readHealthBody(body) {
	if (!body) return null;

	const reader = body.getReader();
	const decoder = new TextDecoder();
	let size = 0;
	let text = '';
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) return JSON.parse(text + decoder.decode());
			size += value.byteLength;
			if (size > MAX_BODY_BYTES) return null;
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

export async function probeEndpoint(target, fetcher = fetch) {
	const start = performance.now();
	let response;
	try {
		response = await fetcher(target.url, {
			redirect: 'manual',
			headers: { accept: 'application/json', 'cache-control': 'no-cache' },
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch {
		return {
			target: target.name,
			status: null,
			requestId: null,
			durationMs: Math.round(performance.now() - start),
			outcome: 'transport_error'
		};
	}

	let outcome = 'http_error';
	if (response.status === 200) {
		const body = await readHealthBody(response.body).catch(() => null);
		outcome = 'invalid_health';
		if (body?.status === 'ok' && (!target.requiresDatabase || body.database === 'reachable')) {
			outcome = 'healthy';
		}
	} else {
		await response.body?.cancel().catch(() => {});
	}
	const requestId = response.headers.get(target.requestIdHeader);
	return {
		target: target.name,
		status: response.status,
		requestId: requestId?.length === 36 && REQUEST_ID_PATTERN.test(requestId) ? requestId : null,
		durationMs: Math.round(performance.now() - start),
		outcome
	};
}

async function run() {
	const synthetic = process.env.SYNTHETIC_FAILURE === 'true';
	const outcomes = await Promise.all(
		TARGETS.map(async (target) => {
			if (synthetic) {
				return probeEndpoint(target, async () =>
					target.name === 'web'
						? new Response(null, { status: 503 })
						: Response.json({ status: 'ok' })
				);
			}
			const first = await probeEndpoint(target);
			if (first.outcome === 'healthy') return first;
			await delay(1000);
			return probeEndpoint(target);
		})
	);

	for (const item of outcomes) console.log(JSON.stringify({ synthetic, ...item }));
	const failedTargets = outcomes.filter((item) => item.outcome !== 'healthy');
	if (process.env.GITHUB_OUTPUT && failedTargets.length) {
		const targets = failedTargets.map(({ target, outcome }) => `${target} (${outcome})`);
		appendFileSync(process.env.GITHUB_OUTPUT, `failed_targets=${targets.join(', ')}\n`);
	}
	if (failedTargets.length) process.exitCode = 1;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) await run();
