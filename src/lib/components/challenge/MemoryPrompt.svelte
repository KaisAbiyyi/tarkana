<script lang="ts">
	import GlyphSequence from '$lib/components/challenge/GlyphSequence.svelte';
	import { parseMissingElementPrompt } from '$lib/shared/presentation/symbols';
	import { getI18nContext } from '$lib/i18n/context';
	import type { QuestionType } from '$lib/shared/constants/challenge';

	type Props = {
		prompt: string;
		questionType: QuestionType;
	};

	let { prompt, questionType }: Props = $props();
	const { locale } = getI18nContext();
	// Parsed from the prompt only: metadata holds the full sequence and must not reach the page.
	let parsed = $derived(
		questionType === 'memory_pattern' ? parseMissingElementPrompt(prompt, locale) : null
	);
</script>

{#if parsed}
	<span class="block">{parsed.before}</span>
	<span class="my-3 block"><GlyphSequence tokens={parsed.tokens} tiles /></span>
	<span class="block">{parsed.after}</span>
{:else}
	{prompt}
{/if}
