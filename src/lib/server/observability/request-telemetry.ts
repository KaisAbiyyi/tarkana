import { logger } from './logger';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const SQLSTATE_PATTERN = /^(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}$/;
const CONNECTION_CODES = new Set([
	'EAI_AGAIN',
	'ECONNABORTED',
	'ECONNREFUSED',
	'ECONNRESET',
	'EHOSTUNREACH',
	'ENETUNREACH',
	'ENOTFOUND',
	'EPIPE',
	'ETIMEDOUT'
]);
const ERROR_CLASSES = new Set([
	'AggregateError',
	'AppError',
	'DatabaseError',
	'DOMException',
	'DrizzleError',
	'DrizzleQueryError',
	'Error',
	'EvalError',
	'RangeError',
	'ReferenceError',
	'SyntaxError',
	'TypeError',
	'URIError'
]);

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

export function recordApiError(
	message: 'api.unhandled' | 'api.health.database',
	path: string,
	requestId: string | undefined,
	error: unknown
): void {
	let errorName: string = typeof error;
	let code: string | undefined;
	try {
		if (error instanceof Error) {
			errorName = 'Error';
			const className = error.constructor.name;
			if (ERROR_CLASSES.has(className)) errorName = className;
		}
		code = driverCode(error) ?? driverCode(ownValue(error, 'cause'));
	} catch {
		// An unusual thrown object must not interrupt error handling.
	}

	logger.error(message, undefined, { requestId, path, context: { errorName, code } });
}

function ownValue(value: unknown, key: 'code' | 'cause'): unknown {
	return value && typeof value === 'object'
		? Object.getOwnPropertyDescriptor(value, key)?.value
		: undefined;
}

function driverCode(error: unknown): string | undefined {
	const code = ownValue(error, 'code');
	if (typeof code !== 'string') return;
	if (CONNECTION_CODES.has(code) || (code.length === 5 && SQLSTATE_PATTERN.test(code))) return code;
}
