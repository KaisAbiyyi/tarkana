// Dependency-free so that functions can import it without pulling in the schema types.

/**
 * Client fields for an unanswered question, built from known keys only so that
 * anything added to stored metadata stays server-side by default.
 */
export function toActiveQuestionMetadata(
	questionType: string,
	metadata: Record<string, unknown>
): { memorize?: string[]; revealSeconds?: number } {
	const result: { memorize?: string[]; revealSeconds?: number } = {};
	if (questionType !== 'memory_pattern') return result;

	const { memorize, revealSeconds } = metadata;
	if (Array.isArray(memorize) && memorize.every((item) => typeof item === 'string')) {
		result.memorize = [...memorize];
	}
	if (typeof revealSeconds === 'number' && Number.isFinite(revealSeconds)) {
		result.revealSeconds = revealSeconds;
	}
	return result;
}
