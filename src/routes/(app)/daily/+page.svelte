<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import type { ApiResponse } from '$lib/shared/types/api';
	import type { StartDailyChallengeResult } from '$lib/server/challenge/daily-challenge-service';
	import { getI18nContext } from '$lib/i18n/context';
	import { clearFreshDailyStart, markFreshDailyStart } from '$lib/client/fresh-daily-start';
	import { formatPercent, formatSeconds } from '$lib/shared/presentation/format';
	import Badge from '$lib/components/primitives/Badge.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import Card from '$lib/components/primitives/Card.svelte';
	import DailyCalendar from '$lib/components/daily/DailyCalendar.svelte';
	import FinishPendingRound from '$lib/components/challenge/FinishPendingRound.svelte';

	type Props = {
		data: PageData;
	};

	let { data }: Props = $props();
	const { locale, t } = getI18nContext();

	let status = $derived(data.dailyStatus);
	let elapsedSeconds = $state(0);
	let secondsLeft = $derived(Math.max(0, data.dailyStatus.secondsUntilReset - elapsedSeconds));
	let loading = $state(false);
	let errorMessage = $state<string | null>(null);

	let timer: ReturnType<typeof setInterval> | undefined;

	onMount(() => {
		timer = setInterval(() => {
			elapsedSeconds += 1;
		}, 1000);
	});

	onDestroy(() => {
		if (timer) clearInterval(timer);
	});

	function formatCountdown(totalSec: number): string {
		const hours = Math.floor(totalSec / 3600);
		const minutes = Math.floor((totalSec % 3600) / 60);
		const seconds = totalSec % 60;
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
	}

	async function handleStartDaily() {
		loading = true;
		errorMessage = null;

		try {
			const res = await fetch('/api/challenge/daily/start', {
				method: 'POST',
				headers: { 'content-type': 'application/json' }
			});
			const payload = (await res.json()) as ApiResponse<StartDailyChallengeResult>;

			if (!payload.ok) {
				errorMessage = payload.error?.message ?? t('daily.startFailed');
				return;
			}

			// A resumed session was not started just now, so it keeps the dialog.
			if (!payload.data.isResumed) markFreshDailyStart(payload.data.sessionId);

			// Redirect to arena with active session
			await goto('/challenge');
		} catch {
			errorMessage = t('daily.startFailed');
		} finally {
			// The arena reads the hint on mount; drop it if the navigation never got there.
			clearFreshDailyStart();
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>{t('label.daily')} — Tarkana</title>
</svelte:head>

<section class="grid gap-8">
	<!-- Hero Banner -->
	<header class="ink-panel grid gap-6 bg-white p-5 md:p-8 lg:grid-cols-[1fr_360px] lg:items-center">
		<div class="space-y-4">
			<div class="flex flex-wrap items-center gap-2">
				<p class="page-kicker">{t('label.daily')}</p>
				<Badge tone="accent">UTC {status.date}</Badge>
				{#if status.attemptStatus === 'completed'}
					<Badge tone="success">{t('label.completed')}</Badge>
				{:else if status.attemptStatus === 'in_progress'}
					<Badge tone="warning">{t('daily.badgeInProgress')}</Badge>
				{:else if status.attemptStatus === 'abandoned'}
					<Badge tone="neutral">{t('daily.badgeForfeited')}</Badge>
				{/if}
			</div>

			<h1 class="page-title">{t('label.daily')}</h1>
			<p class="max-w-2xl text-lg font-semibold text-[var(--color-muted)]">
				{t('daily.intro')}
			</p>

			<div class="grid max-w-xl gap-3 sm:grid-cols-2">
				<div class="border-[3px] border-[var(--color-border)] bg-[var(--color-paper)] p-4">
					<p class="text-xs font-black text-[var(--color-muted)] uppercase">{t('daily.nextIn')}</p>
					<p class="font-mono text-3xl font-black text-[var(--color-text)]">
						{formatCountdown(secondsLeft)}
					</p>
				</div>
				<div class="border-[3px] border-[var(--color-border)] bg-[var(--color-primary)] p-4">
					<p class="text-xs font-black text-[var(--color-text)] uppercase">{t('daily.format')}</p>
					<p class="text-2xl font-black text-[var(--color-text)]">
						{t('daily.questionCount', { count: status.totalQuestions })}
					</p>
				</div>
			</div>
		</div>

		<!-- Action / Status Card -->
		<div
			class="border-[3px] border-[var(--color-border)] bg-[var(--color-paper)] p-6 text-center lg:text-left"
		>
			{#if errorMessage}
				<div class="mb-4 border-2 border-red-500 bg-red-100 p-3 text-sm font-bold text-red-900">
					{errorMessage}
				</div>
			{/if}

			{#if status.attemptStatus === 'not_started'}
				<h3 class="text-xl font-black">{t('dashboard.startChallenge')}</h3>
				<p class="mt-2 text-sm text-[var(--color-muted)]">
					{t('daily.oneAttempt')}
				</p>
				<Button size="lg" class="mt-6 w-full" disabled={loading} onclick={handleStartDaily}>
					{loading ? t('daily.preparing') : t('daily.start')}
				</Button>
			{:else if status.attemptStatus === 'in_progress' && data.unfinishedSessionId}
				<FinishPendingRound sessionId={data.unfinishedSessionId} />
			{:else if status.attemptStatus === 'in_progress'}
				<h3 class="text-xl font-black">{t('daily.inProgressTitle')}</h3>
				<p class="mt-2 text-sm text-[var(--color-muted)]">
					{t('daily.inProgressBody')}
				</p>
				<Button href="/challenge" size="lg" class="mt-6 w-full">{t('daily.resume')}</Button>
			{:else if status.attemptStatus === 'completed' && status.completedAttempt}
				<h3 class="text-xl font-black">{t('daily.resultTitle')}</h3>
				<p class="mt-1 text-sm text-[var(--color-muted)]">{t('daily.completedBody')}</p>

				<div class="mt-4 grid grid-cols-2 gap-2 text-left">
					<div class="border-2 border-[var(--color-border)] bg-white p-3">
						<span class="text-xs font-bold text-[var(--color-muted)]">{t('daily.score')}</span>
						<p class="text-xl font-black">{status.completedAttempt.score}</p>
					</div>
					<div class="border-2 border-[var(--color-border)] bg-white p-3">
						<span class="text-xs font-bold text-[var(--color-muted)]"
							>{t('result.accuracyLabel')}</span
						>
						<p class="text-xl font-black">
							{formatPercent(status.completedAttempt.accuracy, locale)}
						</p>
					</div>
				</div>

				<p class="mt-4 text-xs font-semibold text-[var(--color-muted)]">
					{t('daily.solveTime', {
						time: formatSeconds(status.completedAttempt.totalTimeSeconds, locale)
					})}
				</p>
			{:else if status.attemptStatus === 'abandoned'}
				<h3 class="text-xl font-black text-amber-700">{t('daily.forfeitedTitle')}</h3>
				<p class="mt-2 text-sm text-[var(--color-muted)]">
					{t('daily.forfeitedBody')}
				</p>
			{/if}
		</div>
	</header>

	<!-- Leaderboard Link Banner -->
	<aside
		class="flex flex-col gap-4 border-[3px] border-[var(--color-border)] bg-[var(--color-paper)] p-6 shadow-[var(--shadow-hard-sm)] sm:flex-row sm:items-center sm:justify-between"
	>
		<div>
			<h2 class="text-xl font-black">{t('daily.leaderboardTitle')}</h2>
			<p class="mt-1 text-sm font-semibold text-[var(--color-muted)]">
				{t('daily.leaderboardBody')}
			</p>
		</div>
		<Button href="/leaderboard?tab=daily" variant="secondary" size="md"
			>{t('daily.viewLeaderboard')}</Button
		>
	</aside>

	<DailyCalendar />

	<!-- Information Cards -->
	<div class="grid gap-6 md:grid-cols-3">
		<Card title={t('daily.determinismTitle')} description={t('daily.determinismSubtitle')}>
			<p class="text-sm text-[var(--color-muted)]">
				{t('daily.determinismBody')}
			</p>
		</Card>

		<Card title={t('daily.fairTitle')} description={t('daily.fairSubtitle')}>
			<p class="text-sm text-[var(--color-muted)]">
				{t('daily.fairBody')}
			</p>
		</Card>

		<Card title={t('daily.habitTitle')} description={t('daily.habitSubtitle')}>
			<p class="text-sm text-[var(--color-muted)]">
				{t('daily.habitBody')}
			</p>
		</Card>
	</div>
</section>
