<script lang="ts">
	import { onMount } from 'svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import { getI18nContext } from '$lib/i18n/context';
	import { formatCountdown } from '$lib/shared/time/countdown';
	import type { DailyStatusResult } from '$lib/server/challenge/daily-challenge-service';

	type CardStatus = Pick<DailyStatusResult, 'attemptStatus' | 'secondsUntilReset' | 'streak'>;

	type Props = {
		/** `undefined` while loading, `null` when loading failed. */
		status: CardStatus | null | undefined;
		onRetry?: () => void;
	};

	let { status, onRetry }: Props = $props();
	const { t } = getI18nContext();

	let now = $state(Date.now());
	// Re-anchored whenever a new status arrives.
	let deadline = $derived(Date.now() + (status?.secondsUntilReset ?? 0) * 1000);
	let secondsLeft = $derived(Math.ceil((deadline - now) / 1000));

	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	// Playability follows the attempt, never `completedToday`: a suspicious
	// completion is not counted but must not invite a replay.
	let playable = $derived(
		status?.attemptStatus === 'not_started' || status?.attemptStatus === 'in_progress'
	);

	let message = $derived.by(() => {
		if (!status) return '';
		const { streak, attemptStatus } = status;
		if (attemptStatus === 'completed' && !streak.completedToday) {
			return t('streak.card.notCounted');
		}
		if (streak.completedToday) return '';
		if (streak.freezesPendingUse > 0) {
			return t('streak.card.covered', { count: streak.freezesPendingUse });
		}
		if (attemptStatus === 'abandoned') return '';
		if (streak.state === 'broken') return t('streak.card.broken');
		if (streak.state === 'none') return t('streak.card.none');
		return t('streak.card.atRisk');
	});

	const titles = {
		not_started: 'streak.card.ready',
		in_progress: 'streak.card.inProgress',
		completed: 'streak.card.done',
		abandoned: 'streak.card.forfeited'
	} as const;
</script>

{#if status === undefined}
	<div
		class="min-h-40 animate-pulse border-[3px] border-[var(--color-border)] bg-[var(--color-paper)] p-5"
		role="status"
		data-testid="daily-card-loading"
	>
		<span class="sr-only">{t('streak.card.loading')}</span>
	</div>
{:else if status === null}
	<div
		class="flex flex-col gap-4 border-[3px] border-[var(--color-border)] bg-white p-5 sm:flex-row sm:items-center sm:justify-between"
		role="alert"
		data-testid="daily-card-error"
	>
		<p class="font-bold">{t('streak.card.error')}</p>
		<Button variant="secondary" size="sm" onclick={onRetry}>{t('streak.card.retry')}</Button>
	</div>
{:else}
	<section
		class={`grid gap-4 border-[3px] border-[var(--color-border)] p-5 shadow-[var(--shadow-hard)] md:grid-cols-[1fr_auto] md:items-center md:p-6 ${
			playable ? 'bg-[var(--color-primary)]' : 'bg-white'
		}`}
		aria-labelledby="daily-card-title"
		data-testid="daily-card"
		data-status={status.attemptStatus}
	>
		<div class="min-w-0 space-y-2">
			<p class="text-xs font-black tracking-wide uppercase">{t('label.daily')}</p>
			<h2 id="daily-card-title" class="text-2xl leading-tight font-black">
				{t(titles[status.attemptStatus])}
			</h2>
			<p class="text-sm font-black">
				{t('streak.card.current', { count: status.streak.currentStreak })}
			</p>
			{#if message}<p class="text-sm font-semibold">{message}</p>{/if}
		</div>
		{#if status.attemptStatus === 'not_started'}
			<Button href="/daily" variant="ink" size="lg" class="w-full md:w-auto">
				{t('streak.card.start')}
			</Button>
		{:else if status.attemptStatus === 'in_progress'}
			<Button href="/challenge" variant="ink" size="lg" class="w-full md:w-auto">
				{t('streak.card.resume')}
			</Button>
		{:else}
			<div
				class="border-[3px] border-[var(--color-border)] bg-[var(--color-paper)] p-4 md:min-w-48"
			>
				<p class="text-xs font-black text-[var(--color-muted)] uppercase">
					{t('streak.card.nextIn')}
				</p>
				<p class="font-mono text-3xl font-black" data-testid="daily-countdown">
					{formatCountdown(secondsLeft)}
				</p>
			</div>
		{/if}
	</section>
{/if}
