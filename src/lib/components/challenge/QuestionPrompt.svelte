<script lang="ts">
	import MemoryPrompt from '$lib/components/challenge/MemoryPrompt.svelte';
	import SymbolGlyph from '$lib/components/challenge/SymbolGlyph.svelte';
	import { labelSymbolToken, parseSymbolPrompt } from '$lib/shared/presentation/symbols';
	import { getI18nContext } from '$lib/i18n/context';
	import type { QuestionType } from '$lib/shared/constants/challenge';

	/** A stored prompt as players see it, in the arena and in the result review. */
	type Props = {
		prompt: string;
		questionType: QuestionType;
		headingClass: string;
		/** Smaller shape tiles, for a card that lists many questions. */
		compact?: boolean;
	};

	let { prompt, questionType, headingClass, compact = false }: Props = $props();
	const { locale, t } = getI18nContext();
	let symbolPrompt = $derived(
		questionType === 'symbol_pattern' ? parseSymbolPrompt(prompt, locale) : null
	);

	let textPrompt = $derived.by(() => {
		if (questionType === 'symbol_pattern' || questionType === 'memory_pattern') return prompt;
		const match = /^Find the next number:\s*(.+)$/i.exec(prompt.trim());
		if (match) {
			return t('question.nextNumber', { sequence: match[1] });
		}
		if (import.meta.env?.DEV) console.warn(`[I18N] Missing translation for text prompt: ${prompt}`);
		return prompt;
	});
</script>

{#if symbolPrompt}
	<h2 class={headingClass}>{symbolPrompt.instruction}</h2>
	<div
		class={compact
			? 'mt-3 flex flex-wrap items-center gap-1.5'
			: 'mt-6 flex flex-wrap items-center justify-center gap-2 sm:gap-3'}
		role="group"
		aria-label={symbolPrompt.tokens.map((token) => labelSymbolToken(token, locale)).join(', ')}
	>
		{#each symbolPrompt.tokens as token, index (`${token}-${index}`)}
			<div
				class={[
					'flex items-center justify-center border-[var(--color-border)]',
					compact
						? 'h-11 w-10 border-2'
						: 'symbol-sequence-tile h-20 min-w-16 border-[3px] p-2 shadow-[var(--shadow-hard-sm)] sm:h-24 sm:min-w-20',
					token === '?'
						? ['bg-[var(--color-info)] font-black', compact ? 'text-2xl' : 'text-4xl']
						: 'bg-[var(--color-paper)]'
				]}
				style={compact ? undefined : `--sequence-index: ${index}`}
			>
				{#if token === '?'}
					<span role="img" aria-label={t('arena.unknownSymbol')}>?</span>
				{:else}
					<SymbolGlyph {token} size={compact ? 'sm' : 'lg'} />
				{/if}
			</div>
		{/each}
	</div>
{:else}
	<h2 class={headingClass}>
		{#if questionType === 'memory_pattern'}
			<MemoryPrompt {prompt} {questionType} />
		{:else}
			{textPrompt}
		{/if}
	</h2>
{/if}
