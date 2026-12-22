<script lang="ts">
	import { resolve } from '$app/paths';
	import { getI18nContext } from '$lib/i18n/context';
	import type { DailyStreakDto } from '$lib/shared/types/streak';
	import FlameIcon from './FlameIcon.svelte';

	/** `undefined` while loading, `null` when the streak could not be loaded. */
	let { streak }: { streak: DailyStreakDto | null | undefined } = $props();
	const { t } = getI18nContext();
</script>

{#if streak === undefined}
	<span class="h-10 w-12 shrink-0" aria-hidden="true"></span>
{:else if streak}
	{@const label = t(streak.completedToday ? 'streak.header.done' : 'streak.header.pending', {
		count: streak.currentStreak
	})}
	<a
		href={resolve('/daily')}
		data-testid="streak-indicator"
		data-active={streak.completedToday}
		class={`flex h-10 min-w-12 shrink-0 items-center justify-center gap-1 border-2 px-2 text-sm font-black no-underline ${
			streak.completedToday
				? 'border-[var(--color-border)] bg-[var(--color-primary)] text-[var(--color-ink)]'
				: 'border-dashed border-[var(--color-muted)] bg-white text-[var(--color-muted)]'
		}`}
		aria-label={label}
		title={label}
	>
		<FlameIcon active={streak.completedToday} />
		<span aria-hidden="true">{streak.currentStreak}</span>
	</a>
{/if}
