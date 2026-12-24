export type ShareLink = {
	publicId: string;
	shareUrl: string;
	analyticsShareId: string;
};

/** Publishes a finished session's share page. Resolves to null when it failed. */
export async function createShareLink(sessionId: string): Promise<ShareLink | null> {
	try {
		const response = await fetch('/api/share/create', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ sessionId })
		});
		const body = await response.json();
		return response.ok && body.ok && body.data ? body.data : null;
	} catch {
		return null;
	}
}
