<script lang="ts">
	import { invalidate } from '$app/navigation';
	import type { PageData } from './$types';
	import DailyChallengeCard from '$lib/components/streak/DailyChallengeCard.svelte';
	import { getStreakPublisher } from '$lib/components/streak/context';
	import FirstRunDashboard from '$lib/components/dashboard/FirstRunDashboard.svelte';
	import ActiveDashboard from '$lib/components/dashboard/ActiveDashboard.svelte';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = {
		data: PageData;
	};

	let { data }: Props = $props();
	const { t } = getI18nContext();
	let stats = $derived(data.stats);
	let activeChallenge = $derived(data.activeChallenge);

	// Define first run as having no completed sessions
	let isFirstRun = $derived(stats.totalCompleted === 0);

	const publishStreak = getStreakPublisher();
	$effect(() => {
		Promise.resolve(data.daily).then(
			(status) => status && publishStreak(status.streak),
			() => {}
		);
	});

	const retryDaily = () => invalidate('tarkana:streak');
</script>

<svelte:head>
	<title>{t('dashboard.title')}</title>
	<meta name="description" content={t('dashboard.meta')} />
</svelte:head>

<div class="grid gap-8">
	{#await data.daily}
		<DailyChallengeCard status={undefined} />
	{:then status}
		<DailyChallengeCard {status} onRetry={retryDaily} />
	{:catch}
		<DailyChallengeCard status={null} onRetry={retryDaily} />
	{/await}

	{#if isFirstRun}
		<FirstRunDashboard />
	{:else}
		<ActiveDashboard {stats} {activeChallenge} />
	{/if}
</div>
