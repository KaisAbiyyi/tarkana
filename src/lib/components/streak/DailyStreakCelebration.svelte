<script lang="ts">
	import { getI18nContext } from '$lib/i18n/context';
	import type { DailyStreakResultDto } from '$lib/shared/types/streak';
	import FlameIcon from './FlameIcon.svelte';

	let { streak }: { streak: DailyStreakResultDto } = $props();
	const { t } = getI18nContext();

	const titles = {
		started: 'streak.result.started',
		extended: 'streak.result.extended',
		restarted: 'streak.result.restarted'
	} as const;

	// A restart goes down to day 1, so "+1" would be misleading there.
	let gained = $derived(streak.outcome !== 'restarted');
</script>

<section
	class="border-[3px] border-[var(--color-border)] bg-white p-5 shadow-[var(--shadow-hard)]"
	aria-labelledby="streak-result-title"
	data-testid="streak-celebration"
>
	<div class="flex flex-wrap items-center gap-4">
		<div
			class="grid h-16 w-16 shrink-0 place-items-center border-[3px] border-[var(--color-border)] bg-[var(--color-primary)]"
		>
			<FlameIcon active class="h-9 w-9" />
		</div>
		<div class="min-w-0 flex-1">
			<p class="text-xs font-black tracking-wide text-[var(--color-muted)] uppercase">
				{t('streak.result.title')}
			</p>
			<h2 id="streak-result-title" class="text-2xl leading-tight font-black">
				{t(titles[streak.outcome])}
			</h2>
			<p class="text-lg font-black">{t('streak.result.day', { count: streak.streakLength })}</p>
		</div>
		{#if gained}
			<span
				class="plus-one border-[3px] border-[var(--color-border)] bg-[var(--color-lime)] px-3 py-1 text-3xl font-black"
				data-testid="streak-plus-one"
				dir="ltr">+1</span
			>
		{/if}
	</div>

	{#if streak.milestoneReached}
		<p
			class="mt-4 border-[3px] border-[var(--color-border)] bg-[var(--color-accent)] p-3 font-black"
			data-testid="streak-milestone"
		>
			{t('streak.result.milestone', { count: streak.milestoneReached })}
		</p>
	{/if}

	<ul class="mt-4 grid gap-1 text-sm font-bold">
		{#if streak.freezeEarned}
			<li data-testid="streak-freeze-earned">{t('streak.result.freezeEarned')}</li>
		{/if}
		{#if streak.freezesUsed > 0}
			<li data-testid="streak-freeze-used">
				{t('streak.result.freezeUsed', { count: streak.freezesUsed })}
			</li>
		{/if}
		<li>
			{t('streak.result.freezes', { count: streak.freezesAvailable, max: streak.maxFreezes })}
		</li>
		{#if streak.nextMilestone}
			<li class="text-[var(--color-muted)]">
				{t('streak.result.nextMilestone', { count: streak.nextMilestone })}
			</li>
		{/if}
	</ul>
</section>

<style>
	@media (prefers-reduced-motion: no-preference) {
		.plus-one {
			animation: plus-one 700ms cubic-bezier(0.2, 1.35, 0.4, 1) both;
		}
	}

	@keyframes plus-one {
		from {
			opacity: 0;
			transform: translateY(16px) scale(0.6);
		}
		60% {
			opacity: 1;
			transform: translateY(-4px) scale(1.2);
		}
	}
</style>
