/** Turns a finished session into a duel. Resolves to its public id, or null when it failed. */
export async function createDuelLink(sessionId: string): Promise<string | null> {
	try {
		const response = await fetch('/api/duel/create', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ sessionId })
		});
		const body = await response.json();
		return response.ok && body.ok && body.data ? body.data.publicId : null;
	} catch {
		return null;
	}
}
