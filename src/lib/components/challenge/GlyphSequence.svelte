<script lang="ts">
	import SymbolGlyph from '$lib/components/challenge/SymbolGlyph.svelte';
	import { labelSymbolToken } from '$lib/shared/presentation/symbols';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = {
		/** Shape tokens in order; '?' marks a hidden position. */
		tokens: string[];
		tiles?: boolean;
	};

	let { tokens, tiles = false }: Props = $props();
	const { locale } = getI18nContext();
</script>

<!-- Order follows the document direction (right to left in Arabic), like the reveal panel. -->
<span class="glyph-sequence" class:glyph-sequence--tiles={tiles} aria-hidden="true">
	{#each tokens as token, index (index)}
		<span class="glyph-sequence__item" data-token={token}>
			{#if token === '?'}
				?
			{:else}
				<SymbolGlyph {token} size="sm" decorative />
			{/if}
		</span>
	{/each}
</span>
<span class="sr-only">{tokens.map((token) => labelSymbolToken(token, locale)).join(', ')}</span>

<style>
	.glyph-sequence {
		display: flex;
		min-width: 0;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
	}

	.glyph-sequence__item {
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.glyph-sequence--tiles {
		gap: 0.375rem;
	}

	.glyph-sequence--tiles .glyph-sequence__item {
		width: 2.25rem;
		height: 2.5rem;
		border: 2px solid var(--color-border);
		background: var(--color-paper);
		font-size: 1.5rem;
		font-weight: 900;
		line-height: 1;
	}

	.glyph-sequence--tiles .glyph-sequence__item[data-token='?'] {
		background: var(--color-info);
	}
</style>
