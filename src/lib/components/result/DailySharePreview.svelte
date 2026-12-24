<script lang="ts">
	import { getI18nContext } from '$lib/i18n/context';
	import type { DailyShareDto } from '$lib/shared/types/share';

	let { share }: { share: DailyShareDto } = $props();
	const { t } = getI18nContext();

	// Screen readers get a sentence instead of one emoji name per tile.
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
	role="img"
	aria-label={description}
	data-testid="daily-share-preview"
	dir="auto"
	class="border-2 border-[var(--color-border)] bg-neutral-50 p-3 text-sm font-bold break-all whitespace-pre-wrap select-all"
>
	{share.text}
</div>
