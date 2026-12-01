import { logger } from './logger';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

type ApiResponse = {
	routeId: string | null;
	requestId: string;
	method: string;
	status: number;
	durationMs: number;
};

export function resolveRequestId(candidate: string | null): string {
	return candidate?.length === 36 && REQUEST_ID_PATTERN.test(candidate)
		? candidate
		: crypto.randomUUID();
}

export function recordApiResponse(response: ApiResponse): void {
	if (!response.routeId?.startsWith('/api/')) return;

	const fields = {
		requestId: response.requestId,
		path: response.routeId,
		method: HTTP_METHODS.has(response.method) ? response.method : 'OTHER',
		status: response.status,
		durationMs: Math.round(response.durationMs)
	};
	if (response.status >= 500) logger.error('api.request', undefined, fields);
	else logger.info('api.request', fields);
}
