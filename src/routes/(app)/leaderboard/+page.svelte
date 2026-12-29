<script lang="ts">
	import Icon from '$lib/components/primitives/Icon.svelte';
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { PageData } from './$types';
	import Card from '$lib/components/primitives/Card.svelte';
	import LeaderboardTable from '$lib/components/leaderboard/LeaderboardTable.svelte';
	import DailyLeaderboardTable from '$lib/components/leaderboard/DailyLeaderboardTable.svelte';
	import CategoryLeaderboardTable from '$lib/components/leaderboard/CategoryLeaderboardTable.svelte';
	import WeeklyLeaderboardTable from '$lib/components/leaderboard/WeeklyLeaderboardTable.svelte';
	import Button from '$lib/components/primitives/Button.svelte';
	import Badge from '$lib/components/primitives/Badge.svelte';
	import { analytics } from '$lib/client/analytics';
	import type {
		CategoryLeaderboardEntryDto,
		LeaderboardEntryDto,
		LeaderboardTab,
		WeeklyLeaderboardEntryDto
	} from '$lib/shared/types/leaderboard';
	import { QUESTION_TYPES, type QuestionType } from '$lib/shared/constants/challenge';
	import { RANKED_TIERS, type RankedTier } from '$lib/shared/constants/rank';
	import { labelQuestionType, labelRank } from '$lib/shared/presentation/format';
	import { getI18nContext } from '$lib/i18n/context';

	type Props = {
		data: PageData;
	};

	let { data }: Props = $props();
	const { locale, t } = getI18nContext();

	let activeTab = $derived(data.tab as LeaderboardTab);
	let selectedDate = $derived(data.date);
	let selectedTier = $derived(data.selectedTier as RankedTier);
	let selectedCategory = $derived(data.selectedCategory as QuestionType);

	// Weekly leaderboard state
	let weeklyEntries = $state<WeeklyLeaderboardEntryDto[]>([]);
	let isLoadingWeekly = $state(false);
	let weeklyError = $state<string | null>(null);
	let hasMoreWeekly = $state(false);

	// Global leaderboard state
	let globalEntries = $state<LeaderboardEntryDto[]>([]);
	let isLoadingGlobal = $state(false);
	let globalError = $state<string | null>(null);
	let hasMoreGlobal = $state(false);

	// Tier leaderboard state
	let tierEntries = $state<LeaderboardEntryDto[]>([]);
	let isLoadingTier = $state(false);
	let tierError = $state<string | null>(null);
	let hasMoreTier = $state(false);

	// Category leaderboard state
	let categoryEntries = $state<CategoryLeaderboardEntryDto[]>([]);
	let isLoadingCategory = $state(false);
	let categoryError = $state<string | null>(null);
	let hasMoreCategory = $state(false);

	// Countdown timer for daily and weekly reset
	let elapsedSeconds = $state(0);
	let initialResetSeconds = $derived(data.dailyLeaderboard.secondsUntilReset);
	let secondsLeft = $derived(
		initialResetSeconds !== null ? Math.max(0, initialResetSeconds - elapsedSeconds) : null
	);

	let initialWeeklyResetSeconds = $derived(data.weeklyLeaderboard?.secondsUntilReset ?? null);
	let weeklySecondsLeft = $derived(
		initialWeeklyResetSeconds !== null
			? Math.max(0, initialWeeklyResetSeconds - elapsedSeconds)
			: null
	);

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

	function formatWeeklyCountdown(totalSec: number): string {
		const days = Math.floor(totalSec / 86400);
		const hours = Math.floor((totalSec % 86400) / 3600);
		const minutes = Math.floor((totalSec % 3600) / 60);
		const seconds = totalSec % 60;
		const pad = (n: number) => String(n).padStart(2, '0');
		if (days > 0) {
			return `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
		}
		return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
	}

	$effect(() => {
		if (data.weeklyLeaderboard) {
			weeklyEntries = data.weeklyLeaderboard.items;
			hasMoreWeekly = data.weeklyLeaderboard.items.length === 50;
		}
	});

	$effect(() => {
		if (data.globalLeaderboard) {
			globalEntries = data.globalLeaderboard.items;
			hasMoreGlobal = data.globalLeaderboard.items.length === 50;
		}
	});

	$effect(() => {
		if (data.tierLeaderboard) {
			tierEntries = data.tierLeaderboard.items;
			hasMoreTier = data.tierLeaderboard.items.length === 50;
		}
	});

	$effect(() => {
		if (data.categoryLeaderboard) {
			categoryEntries = data.categoryLeaderboard.items;
			hasMoreCategory = data.categoryLeaderboard.items.length === 50;
		}
	});

	function handleTabChange(tab: LeaderboardTab) {
		analytics.track('leaderboard_tab_switched', {
			from_tab: activeTab,
			to_tab: tab,
			selected_filter:
				tab === 'tier' ? selectedTier : tab === 'category' ? selectedCategory : undefined
		});

		const url = new URL(window.location.href);
		url.searchParams.set('tab', tab);
		if (tab === 'tier' && !url.searchParams.has('tier')) {
			url.searchParams.set('tier', selectedTier);
		}
		if (tab === 'category' && !url.searchParams.has('category')) {
			url.searchParams.set('category', selectedCategory);
		}
		goto(url.toString(), { keepFocus: true, noScroll: true });
	}

	async function loadMoreWeekly() {
		if (isLoadingWeekly) return;
		isLoadingWeekly = true;
		weeklyError = null;
		try {
			const res = await fetch(
				`/api/leaderboard?scope=weekly&limit=50&offset=${weeklyEntries.length}`
			);
			if (!res.ok) throw new Error(t('leaderboard.loadFailed'));
			const json = await res.json();
			const newEntries = json.items as WeeklyLeaderboardEntryDto[];
			if (newEntries.length < 50) {
				hasMoreWeekly = false;
			}
			weeklyEntries = [...weeklyEntries, ...newEntries];
		} catch (e: unknown) {
			weeklyError = e instanceof Error ? e.message : t('leaderboard.loadFailed');
		} finally {
			isLoadingWeekly = false;
		}
	}

	function handleTierChange(tier: RankedTier) {
		const url = new URL(window.location.href);
		url.searchParams.set('tab', 'tier');
		url.searchParams.set('tier', tier);
		goto(url.toString(), { keepFocus: true, noScroll: true });
	}

	function handleCategoryChange(cat: QuestionType) {
		const url = new URL(window.location.href);
		url.searchParams.set('tab', 'category');
		url.searchParams.set('category', cat);
		goto(url.toString(), { keepFocus: true, noScroll: true });
	}

	function handleDateChange(event: Event) {
		const target = event.target as HTMLInputElement;
		if (!target.value) return;
		const url = new URL(window.location.href);
		url.searchParams.set('tab', 'daily');
		url.searchParams.set('date', target.value);
		goto(url.toString());
	}

	async function loadMoreGlobal() {
		if (isLoadingGlobal) return;
		isLoadingGlobal = true;
		globalError = null;
		try {
			const res = await fetch(`/api/leaderboard?limit=50&offset=${globalEntries.length}`);
			if (!res.ok) throw new Error(t('leaderboard.loadFailed'));
			const json = await res.json();
			const newEntries = json.items as LeaderboardEntryDto[];
			if (newEntries.length < 50) {
				hasMoreGlobal = false;
			}
			globalEntries = [...globalEntries, ...newEntries];
		} catch (e: unknown) {
			globalError = e instanceof Error ? e.message : t('leaderboard.loadFailed');
		} finally {
			isLoadingGlobal = false;
		}
	}

	async function loadMoreTier() {
		if (isLoadingTier) return;
		isLoadingTier = true;
		tierError = null;
		try {
			const res = await fetch(
				`/api/leaderboard?scope=tier&rank=${encodeURIComponent(selectedTier)}&limit=50&offset=${tierEntries.length}`
			);
			if (!res.ok) throw new Error(t('leaderboard.loadFailed'));
			const json = await res.json();
			const newEntries = json.items as LeaderboardEntryDto[];
			if (newEntries.length < 50) {
				hasMoreTier = false;
			}
			tierEntries = [...tierEntries, ...newEntries];
		} catch (e: unknown) {
			tierError = e instanceof Error ? e.message : t('leaderboard.loadFailed');
		} finally {
			isLoadingTier = false;
		}
	}

	async function loadMoreCategory() {
		if (isLoadingCategory) return;
		isLoadingCategory = true;
		categoryError = null;
		try {
			const res = await fetch(
				`/api/leaderboard?scope=category&category=${encodeURIComponent(selectedCategory)}&limit=50&offset=${categoryEntries.length}`
			);
			if (!res.ok) throw new Error(t('leaderboard.loadFailed'));
			const json = await res.json();
			const newEntries = json.items as CategoryLeaderboardEntryDto[];
			if (newEntries.length < 50) {
				hasMoreCategory = false;
			}
			categoryEntries = [...categoryEntries, ...newEntries];
		} catch (e: unknown) {
			categoryError = e instanceof Error ? e.message : t('leaderboard.loadFailed');
		} finally {
			isLoadingCategory = false;
		}
	}
</script>

<svelte:head>
	<title>{t('leaderboard.title')}</title>
	<meta name="description" content={t('leaderboard.meta')} />
</svelte:head>

<section class="grid gap-8">
	<!-- Tab Navigation -->
	<nav
		aria-label="Leaderboard views"
		class="flex flex-wrap border-b-[3px] border-[var(--color-border)]"
	>
		<button
			type="button"
			class="px-5 py-3 text-sm font-black uppercase transition-colors sm:text-base
			{activeTab === 'daily'
				? 'border-b-4 border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]'
				: 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}"
			onclick={() => handleTabChange('daily')}
		>
			{t('leaderboard.tabDaily')}
		</button>
		<button
			type="button"
			class="px-5 py-3 text-sm font-black uppercase transition-colors sm:text-base
			{activeTab === 'weekly'
				? 'border-b-4 border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]'
				: 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}"
			onclick={() => handleTabChange('weekly')}
		>
			{t('leaderboard.tabWeekly')}
		</button>
		<button
			type="button"
			class="px-5 py-3 text-sm font-black uppercase transition-colors sm:text-base
			{activeTab === 'global'
				? 'border-b-4 border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]'
				: 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}"
			onclick={() => handleTabChange('global')}
		>
			{t('leaderboard.tabGlobal')}
		</button>
		<button
			type="button"
			class="px-5 py-3 text-sm font-black uppercase transition-colors sm:text-base
			{activeTab === 'tier'
				? 'border-b-4 border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]'
				: 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}"
			onclick={() => handleTabChange('tier')}
		>
			{t('leaderboard.tabTier')}
		</button>
		<button
			type="button"
			class="px-5 py-3 text-sm font-black uppercase transition-colors sm:text-base
			{activeTab === 'category'
				? 'border-b-4 border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]'
				: 'text-[var(--color-muted)] hover:text-[var(--color-text)]'}"
			onclick={() => handleTabChange('category')}
		>
			{t('leaderboard.tabCategory')}
		</button>
	</nav>

	{#if activeTab === 'daily'}
		<!-- Daily Leaderboard View -->
		<header class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<div class="flex flex-wrap items-center gap-2">
					<p class="page-kicker">{t('leaderboard.tabDaily')}</p>
					<Badge tone="accent">UTC {data.dailyLeaderboard.date}</Badge>
					<Badge tone="neutral">
						{t('leaderboard.participants', {
							count: data.dailyLeaderboard.totalParticipants
						})}
					</Badge>
				</div>
				<h1 class="page-title mt-1">{t('leaderboard.tabDaily')}</h1>
				<p class="mt-2 max-w-2xl text-base font-semibold text-[var(--color-muted)]">
					{t('leaderboard.dailyIntro')}
				</p>
			</div>

			<!-- Date selector and countdown -->
			<div class="flex flex-col gap-2 sm:items-end">
				{#if secondsLeft !== null}
					<div
						class="border-2 border-[var(--color-border)] bg-[var(--color-paper)] px-3 py-1.5 text-right"
					>
						<span class="text-[10px] font-black text-[var(--color-muted)] uppercase"
							>{t('leaderboard.weeklyResetIn')}</span
						>
						<p class="font-mono text-base font-black text-[var(--color-text)]">
							{formatCountdown(secondsLeft)}
						</p>
					</div>
				{/if}

				<div class="flex items-center gap-2">
					<label
						for="daily-date-picker"
						class="text-xs font-black text-[var(--color-muted)] uppercase"
					>
						{t('leaderboard.dateUtc')}
					</label>
					<input
						id="daily-date-picker"
						type="date"
						value={selectedDate}
						max={data.date}
						class="border-2 border-[var(--color-border)] bg-white px-2 py-1 text-sm font-bold"
						onchange={handleDateChange}
					/>
				</div>
			</div>
		</header>

		<Card title="{t('leaderboard.topReasoners')} — UTC {data.dailyLeaderboard.date}">
			<DailyLeaderboardTable
				entries={data.dailyLeaderboard.items}
				currentUserEntry={data.dailyLeaderboard.currentUserEntry}
				guestHypotheticalEntry={data.dailyLeaderboard.guestHypotheticalEntry}
			/>
		</Card>
	{:else if activeTab === 'weekly'}
		<!-- Weekly Performance Leaderboard View -->
		{#if data.isGuest}
			<div
				class="border-[3px] border-[var(--color-border)] bg-amber-50 p-8 text-center shadow-[var(--shadow-hard-sm)]"
			>
				<h2 class="text-2xl font-black text-amber-950">{t('leaderboard.tabWeekly')}</h2>
				<p class="mt-2 text-sm font-bold text-amber-800">
					{t('leaderboard.weeklyIntro')}
				</p>
				<Button href="/auth/login" variant="primary" class="mt-4">
					{t('nav.login')}
				</Button>
			</div>
		{:else if data.weeklyLeaderboard}
			<header class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<p class="page-kicker">{t('leaderboard.tabWeekly')}</p>
						<Badge tone="accent">{data.weeklyLeaderboard.weekLabel}</Badge>
						<Badge tone="neutral">
							{data.weeklyLeaderboard.totalParticipants}
							{t('leaderboard.sessionsPlayed')}
						</Badge>
					</div>
					<h1 class="page-title mt-1">{t('leaderboard.tabWeekly')}</h1>
					<p class="mt-2 max-w-2xl text-base font-semibold text-[var(--color-muted)] sm:text-lg">
						{t('leaderboard.weeklyIntro')}
					</p>
				</div>

				{#if weeklySecondsLeft !== null}
					<div
						class="border-2 border-[var(--color-border)] bg-[var(--color-paper)] px-3 py-1.5 text-right sm:self-start"
					>
						<span class="text-[10px] font-black text-[var(--color-muted)] uppercase">
							{t('leaderboard.weeklyResetIn')}
						</span>
						<p class="font-mono text-base font-black text-[var(--color-text)]">
							{formatWeeklyCountdown(weeklySecondsLeft)}
						</p>
					</div>
				{/if}
			</header>

			<Card title={t('leaderboard.tabWeekly')}>
				<WeeklyLeaderboardTable
					entries={weeklyEntries}
					currentUserEntry={data.weeklyCurrentUserEntry}
					currentUserProgress={data.weeklyCurrentUserProgress}
					isQualified={data.weeklyIsQualified}
					currentUserId={data.currentUserId ?? undefined}
				/>

				{#if hasMoreWeekly}
					<div class="mt-6 flex flex-col items-center gap-2">
						{#if weeklyError}
							<p class="text-sm font-bold text-red-600">{weeklyError}</p>
							<Button variant="secondary" onclick={loadMoreWeekly} disabled={isLoadingWeekly}>
								{isLoadingWeekly ? t('prep.loading') : t('common.tryAgain')}
							</Button>
						{:else}
							<Button variant="secondary" onclick={loadMoreWeekly} disabled={isLoadingWeekly}>
								{isLoadingWeekly ? t('prep.loading') : t('history.loadMore')}
							</Button>
						{/if}
					</div>
				{/if}
			</Card>
		{/if}
	{:else if activeTab === 'global'}
		<!-- Global All-Time Leaderboard View -->
		{#if data.isGuest}
			<div
				class="border-[3px] border-[var(--color-border)] bg-amber-50 p-8 text-center shadow-[var(--shadow-hard-sm)]"
			>
				<h2 class="text-2xl font-black text-amber-950">Competitive Logic Rating</h2>
				<p class="mt-2 text-sm font-bold text-amber-800">
					Global All-Time rankings require an authenticated account.
				</p>
				<Button href="/auth/login" variant="primary" class="mt-4">
					{t('nav.login')}
				</Button>
			</div>
		{:else if data.globalLeaderboard}
			<header>
				<p class="page-kicker">{t('leaderboard.globalAllTime')}</p>
				<h1 class="page-title">{t('leaderboard.heading')}</h1>
				<p class="mt-3 max-w-2xl text-lg font-semibold text-[var(--color-muted)]">
					{t('leaderboard.intro')}
				</p>
			</header>

			<Card title={t('leaderboard.topReasoners')}>
				<LeaderboardTable
					entries={globalEntries}
					currentUserEntry={data.globalCurrentUserEntry}
					currentUserId={data.currentUserId ?? undefined}
				/>

				{#if hasMoreGlobal}
					<div class="mt-6 flex flex-col items-center gap-2">
						{#if globalError}
							<p class="text-sm font-bold text-red-600">{globalError}</p>
							<Button variant="secondary" onclick={loadMoreGlobal} disabled={isLoadingGlobal}>
								{isLoadingGlobal ? t('prep.loading') : t('common.tryAgain')}
							</Button>
						{:else}
							<Button variant="secondary" onclick={loadMoreGlobal} disabled={isLoadingGlobal}>
								{isLoadingGlobal ? t('prep.loading') : t('history.loadMore')}
							</Button>
						{/if}
					</div>
				{/if}
			</Card>
		{/if}
	{:else if activeTab === 'tier'}
		<!-- Logic Rank Tier Leaderboard View -->
		{#if data.isGuest}
			<div
				class="border-[3px] border-[var(--color-border)] bg-amber-50 p-8 text-center shadow-[var(--shadow-hard-sm)]"
			>
				<h2 class="text-2xl font-black text-amber-950">Logic Rank Tier Leaderboard</h2>
				<p class="mt-2 text-sm font-bold text-amber-800">
					Tier rankings require an authenticated account.
				</p>
				<Button href="/auth/login" variant="primary" class="mt-4">
					{t('nav.login')}
				</Button>
			</div>
		{:else}
			<header>
				<p class="page-kicker">{t('leaderboard.tabTier')}</p>
				<h1 class="page-title">{labelRank(selectedTier, locale)}</h1>
				<p class="mt-3 max-w-2xl text-base font-semibold text-[var(--color-muted)] sm:text-lg">
					{t('leaderboard.tierIntro')}
				</p>
			</header>

			<!-- Tier Selector Pills -->
			<nav aria-label={t('leaderboard.selectTier')} class="flex flex-wrap gap-2">
				{#each RANKED_TIERS as tier (tier)}
					<button
						type="button"
						class="border-2 border-[var(--color-border)] px-4 py-2 text-xs font-black uppercase shadow-[var(--shadow-hard-sm)] transition-all
						{selectedTier === tier
							? 'bg-[var(--color-primary)] text-black'
							: 'bg-white text-[var(--color-text)] hover:bg-gray-100'}"
						onclick={() => handleTierChange(tier)}
					>
						{labelRank(tier, locale)}
					</button>
				{/each}
			</nav>

			{#if data.currentUserRank === 'Unranked'}
				<div
					class="border-2 border-dashed border-amber-500 bg-amber-50 p-4 text-xs font-bold text-amber-900 sm:text-sm"
				>
					<Icon name="alert" />
					{t('leaderboard.unrankedNotice')}
				</div>
			{/if}

			{#if data.tierLeaderboard}
				<Card title="{labelRank(selectedTier, locale)} — {t('leaderboard.topReasoners')}">
					<LeaderboardTable
						entries={tierEntries}
						currentUserEntry={data.tierCurrentUserEntry}
						currentUserId={data.currentUserId ?? undefined}
					/>

					{#if hasMoreTier}
						<div class="mt-6 flex flex-col items-center gap-2">
							{#if tierError}
								<p class="text-sm font-bold text-red-600">{tierError}</p>
								<Button variant="secondary" onclick={loadMoreTier} disabled={isLoadingTier}>
									{isLoadingTier ? t('prep.loading') : t('common.tryAgain')}
								</Button>
							{:else}
								<Button variant="secondary" onclick={loadMoreTier} disabled={isLoadingTier}>
									{isLoadingTier ? t('prep.loading') : t('history.loadMore')}
								</Button>
							{/if}
						</div>
					{/if}
				</Card>
			{/if}
		{/if}
	{:else if activeTab === 'category'}
		<!-- Category Mastery Leaderboard View -->
		{#if data.isGuest}
			<div
				class="border-[3px] border-[var(--color-border)] bg-amber-50 p-8 text-center shadow-[var(--shadow-hard-sm)]"
			>
				<h2 class="text-2xl font-black text-amber-950">Category Mastery Leaderboard</h2>
				<p class="mt-2 text-sm font-bold text-amber-800">
					Category mastery rankings require an authenticated account.
				</p>
				<Button href="/auth/login" variant="primary" class="mt-4">
					{t('nav.login')}
				</Button>
			</div>
		{:else}
			<header>
				<p class="page-kicker">{t('leaderboard.tabCategory')}</p>
				<h1 class="page-title">{labelQuestionType(selectedCategory, locale)}</h1>
				<p class="mt-3 max-w-2xl text-base font-semibold text-[var(--color-muted)] sm:text-lg">
					{t('leaderboard.categoryIntro')}
				</p>
			</header>

			<!-- Category Selector Pills -->
			<nav aria-label={t('leaderboard.selectCategory')} class="flex flex-wrap gap-2">
				{#each QUESTION_TYPES as cat (cat)}
					<button
						type="button"
						class="border-2 border-[var(--color-border)] px-4 py-2 text-xs font-black uppercase shadow-[var(--shadow-hard-sm)] transition-all
						{selectedCategory === cat
							? 'bg-[var(--color-primary)] text-black'
							: 'bg-white text-[var(--color-text)] hover:bg-gray-100'}"
						onclick={() => handleCategoryChange(cat)}
					>
						{labelQuestionType(cat, locale)}
					</button>
				{/each}
			</nav>

			{#if data.categoryLeaderboard}
				<Card
					title="{labelQuestionType(selectedCategory, locale)} — {t('leaderboard.topReasoners')}"
				>
					<CategoryLeaderboardTable
						entries={categoryEntries}
						currentUserEntry={data.categoryCurrentUserEntry?.entry}
						currentUserId={data.currentUserId ?? undefined}
						provisionalProgress={data.categoryCurrentUserEntry?.provisionalProgress}
						isQualified={data.categoryCurrentUserEntry?.isQualified ?? false}
					/>

					{#if hasMoreCategory}
						<div class="mt-6 flex flex-col items-center gap-2">
							{#if categoryError}
								<p class="text-sm font-bold text-red-600">{categoryError}</p>
								<Button variant="secondary" onclick={loadMoreCategory} disabled={isLoadingCategory}>
									{isLoadingCategory ? t('prep.loading') : t('common.tryAgain')}
								</Button>
							{:else}
								<Button variant="secondary" onclick={loadMoreCategory} disabled={isLoadingCategory}>
									{isLoadingCategory ? t('prep.loading') : t('history.loadMore')}
								</Button>
							{/if}
						</div>
					{/if}
				</Card>
			{/if}
		{/if}
	{/if}
</section>
