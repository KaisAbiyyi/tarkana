<script lang="ts">
	import { getI18nContext } from '$lib/i18n/context';
	import Icon from '$lib/components/primitives/Icon.svelte';
	import {
		DAILY_SHARE_TILE_STYLES,
		DAILY_SHARE_TILES_PER_ROW
	} from '$lib/shared/constants/daily-share';
	import type { DailyShareDto } from '$lib/shared/types/share';

	let { share }: { share: DailyShareDto } = $props();
	const { t } = getI18nContext();

	const legend = [
		['fast', 'share.grid.fast'],
		['slow', 'share.grid.slow'],
		['miss', 'share.grid.missed']
	] as const;

	// Screen readers get one sentence instead of one shape per tile.
	let description = $derived.by(() => {
		const count = (tile: DailyShareDto['tiles'][number]) =>
			share.tiles.filter((item) => item === tile).length;
		return [
			`${t('share.grid.header', { number: share.number })}.`,
			t('share.grid.alt', {
				correct: share.tiles.length - count('miss'),
				total: share.tiles.length,
				fast: count('fast'),
				slow: count('slow'),
				missed: count('miss')
			}),
			share.streak > 0 ? t('share.grid.altStreak', { streak: share.streak }) : '',
			share.percentile === null
				? ''
				: `${t('share.grid.percentile', { percent: share.percentile })}.`
		]
			.filter(Boolean)
			.join(' ');
	});
</script>

<div
	data-testid="daily-share-preview"
	class="border-2 border-[var(--color-border)] bg-neutral-50 p-3"
>
	<div
		role="img"
		aria-label={description}
		class="mx-auto grid w-fit gap-1.5"
		style:grid-template-columns="repeat({DAILY_SHARE_TILES_PER_ROW}, 2.75rem)"
	>
		{#each share.tiles as tile, index (index)}
			{@const style = DAILY_SHARE_TILE_STYLES[tile]}
			<span
				data-tile={tile}
				class="flex size-11 items-center justify-center border-[3px] border-[var(--color-border)] text-xl"
				style:background={style.fill}
				style:color={style.ink}
			>
				<Icon name={style.icon} />
			</span>
		{/each}
	</div>

	<ul class="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs font-bold">
		{#each legend as [tile, label] (tile)}
			{@const style = DAILY_SHARE_TILE_STYLES[tile]}
			<li class="flex items-center gap-1.5">
				<span
					class="flex size-5 items-center justify-center border-2 border-[var(--color-border)]"
					style:background={style.fill}
					style:color={style.ink}
				>
					<Icon name={style.icon} />
				</span>
				{t(label)}
			</li>
		{/each}
	</ul>

	<p
		data-testid="daily-share-text"
		dir="auto"
		class="mt-3 border-t-2 border-[var(--color-border)] pt-2 text-sm font-bold break-all whitespace-pre-wrap select-all"
	>
		{share.text}
	</p>
</div>
