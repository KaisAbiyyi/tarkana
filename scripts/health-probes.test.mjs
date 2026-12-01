import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probeEndpoint, TARGETS } from './health-probes.mjs';

const [web, edge] = TARGETS;
const requestId = 'a34f5b6c-7d8e-4901-8abc-1234567890ab';

test('validates HTTP status and the web database health field', async () => {
	const ok = await probeEndpoint(web, async () =>
		Response.json(
			{ status: 'ok', database: 'reachable' },
			{ headers: { 'x-request-id': requestId } }
		)
	);
	assert.equal(ok.outcome, 'healthy');
	assert.equal(ok.status, 200);
	assert.equal(ok.requestId, requestId);
	assert.ok(ok.durationMs >= 0);

	const degraded = await probeEndpoint(web, async () =>
		Response.json({ status: 'ok', database: 'unreachable' })
	);
	assert.equal(degraded.outcome, 'invalid_health');
	const outage = await probeEndpoint(
		edge,
		async () => new Response('private value', { status: 503 })
	);
	assert.equal(outage.outcome, 'http_error');
	assert.equal(outage.status, 503);
	assert.doesNotMatch(JSON.stringify(outage), /private value/);
});

test('does not emit remote error details, invalid identifiers or oversized bodies', async () => {
	const output = await probeEndpoint(
		edge,
		async () =>
			new Response('secret'.repeat(1000), {
				headers: { 'sb-request-id': 'person@example.invalid' }
			})
	);
	assert.equal(output.outcome, 'invalid_health');
	assert.equal(output.requestId, null);
	assert.doesNotMatch(JSON.stringify(output), /secret|person@example\.invalid/);

	const failed = await probeEndpoint(edge, async () => {
		throw new Error('connection string with sensitive data');
	});
	assert.equal(failed.outcome, 'transport_error');
	assert.doesNotMatch(JSON.stringify(failed), /sensitive data/);
});
