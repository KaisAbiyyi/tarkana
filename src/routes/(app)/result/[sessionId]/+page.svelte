<script lang="ts">
	import type { PageData } from './$types';
	import Button from '$lib/components/primitives/Button.svelte';
	import QuestionReviewList, {
		type ReviewFilter
	} from '$lib/components/result/QuestionReviewList.svelte';
	import RoundCategoryBreakdown from '$lib/components/result/RoundCategoryBreakdown.svelte';
	import ResultSummary from '$lib/components/result/ResultSummary.svelte';
	import ShareResultModal from '$lib/components/result/ShareResultModal.svelte';
	import { getI18nContext } from '$lib/i18n/context';
	import { onMount } from 'svelte';
	import { afterNavigate, goto, invalidate } from '$app/navigation';
	import DailyStreakCelebration from '$lib/components/streak/DailyStreakCelebration.svelte';
	import { analytics } from '$lib/client/analytics';
	import { createDuelLink } from '$lib/client/create-duel';
	import { createShareLink } from '$lib/client/create-share';
	import type { QuestionType } from '$lib/shared/constants/challenge';

	type Props = {
		data: PageData;
	};

	let { data }: Props = $props();
	const { t } = getI18nContext();
	let result = $derived(data.result);

	let isShareModalOpen = $state(false);
	let isCreatingShare = $state(false);
	let isCreatingDuel = $state(false);
	let duelFailed = $state(false);
	let shareFailed = $state(false);
	let sharePublicId = $state<string | null>(null);
	let shareUrl = $state<string | null>(null);
	let shareAnalyticsId = $state<string | null>(null);

	onMount(() => {
		if (result.canClaim) {
			analytics.track('claim_cta_viewed', {
				session_id: result.sessionId,
				placement: 'result_banner'
			});
		}
	});

	// The header loaded before this daily was finished; refresh it.
	afterNavigate(() => {
		if (result.challengeType === 'daily') void invalidate('tarkana:streak');
	});

	async function handleShare() {
		if (result.isSuspicious) return;
		if (sharePublicId && shareUrl) {
			isShareModalOpen = true;
			return;
		}

		isCreatingShare = true;
		shareFailed = false;
		const share = await createShareLink(result.sessionId);
		if (share) {
			sharePublicId = share.publicId;
			shareUrl = share.shareUrl;
			shareAnalyticsId = share.analyticsShareId;
			isShareModalOpen = true;
		} else {
			shareFailed = true;
		}
		isCreatingShare = false;
	}

	async function handleChallengeFriend() {
		if (result.isSuspicious) return;
		isCreatingDuel = true;
		duelFailed = false;
		const duelId = await createDuelLink(result.sessionId);
		if (duelId) await goto(`/duel/${duelId}`);
		else duelFailed = true;
		isCreatingDuel = false;
	}

	function handleReviewFilterChange(filter: ReviewFilter) {
		analytics.track('review_filter_applied', {
			session_id: result.sessionId,
			filter
		});
	}

	function handlePracticeCategory(
		category: QuestionType,
		roundAccuracy: number,
		isSingleCategory: boolean
	) {
		analytics.track('practice_weakest_category_clicked', {
			session_id: result.sessionId,
			category,
			round_accuracy: roundAccuracy,
			is_single_category: isSingleCategory
		});
	}
</script>

<svelte:head>
	<title>{t('result.title')}</title>
	<meta name="description" content={t('result.meta')} />
</svelte:head>

<section class="grid grid-cols-1 gap-8 wrap-break-word hyphens-auto">
	<header class="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
		<div>
			<p class="page-kicker">{t('result.completed')}</p>
			<h1 class="page-title">{t('result.review')}</h1>
		</div>
		<div class="flex flex-wrap gap-3">
			{#if !result.isSuspicious && (result.challengeType === 'standard' || result.challengeType === 'quick')}
				<div class="grid content-start gap-2">
					<Button onclick={handleChallengeFriend} variant="primary" disabled={isCreatingDuel}>
						{isCreatingDuel ? t('duel.creating') : t('duel.challengeAFriend')}
					</Button>
					{#if duelFailed}
						<p role="alert" class="max-w-xs text-sm font-bold text-red-700">
							{t('duel.createFailed')}
						</p>
					{/if}
				</div>
			{/if}
			{#if !result.isSuspicious}
				<div class="grid content-start gap-2">
					<Button onclick={handleShare} variant="secondary" disabled={isCreatingShare}>
						{isCreatingShare ? t('result.creatingShare') : t('result.shareResult')}
					</Button>
					{#if shareFailed}
						<p role="alert" class="max-w-xs text-sm font-bold text-red-700">
							{t('share.createFailed')}
						</p>
					{/if}
				</div>
			{/if}
			<Button href="/challenge">{t('result.retry')}</Button>
			<Button href="/leaderboard" variant="secondary">{t('nav.leaderboard')}</Button>
		</div>
	</header>

	{#if result.dailyStreak}
		<DailyStreakCelebration streak={result.dailyStreak} />
	{/if}

	{#if result.canClaim}
		<div
			data-testid="guest-claim-banner"
			class="border-[3px] border-[var(--color-border)] bg-[var(--color-primary)] p-6 shadow-[var(--shadow-hard)]"
		>
			<div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
				<div>
					<span
						class="mb-2 inline-block border-2 border-[var(--color-border)] bg-black px-2 py-0.5 text-xs font-black text-white uppercase"
					>
						{t('challenge.guestMode')}
					</span>
					<h2 class="text-xl font-black text-black">{t('result.saveProgress')}</h2>
					<p class="mt-1 max-w-xl text-sm font-bold text-black/80">
						{t('result.guestClaimPrompt')}
					</p>
				</div>
				<div class="flex shrink-0 flex-wrap gap-2">
					<Button href={`/auth/register?claimSession=${result.sessionId}`}>
						{t('nav.register')}
					</Button>
					<Button href={`/auth/login?claimSession=${result.sessionId}`} variant="secondary">
						{t('nav.login')}
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<ResultSummary
		totalScore={result.totalScore}
		accuracy={result.accuracy}
		correctAnswers={result.correctAnswers}
		wrongAnswers={result.wrongAnswers}
		averageTimeSeconds={result.averageTimeSeconds}
		ratingDelta={result.ratingDelta}
		rankBefore={result.rankBefore}
		rankAfter={result.rankAfter}
		rankPromoted={result.rankPromoted}
		rankProgress={result.rankProgress}
		isSuspicious={result.isSuspicious}
	/>

	<RoundCategoryBreakdown review={result.review} onPracticeClick={handlePracticeCategory} />

	<section class="grid grid-cols-1 gap-4">
		<h2 class="text-3xl font-black">{t('result.questionReview')}</h2>
		<QuestionReviewList review={result.review} onFilterChange={handleReviewFilterChange} />
	</section>
</section>

{#if isShareModalOpen && sharePublicId && shareUrl}
	<ShareResultModal
		isOpen={isShareModalOpen}
		onClose={() => (isShareModalOpen = false)}
		sessionId={result.sessionId}
		publicId={sharePublicId}
		{shareUrl}
		analyticsShareId={shareAnalyticsId ?? undefined}
		totalScore={result.totalScore}
		accuracy={result.accuracy}
		totalTimeSeconds={result.totalTimeSeconds}
		logicRank={result.rankAfter}
		challengeType={result.challengeType ?? 'standard'}
		challengeDate={result.challengeDate}
		questions={result.review.map((q) => ({
			orderIndex: q.orderIndex,
			isCorrect: q.isCorrect
		}))}
	/>
{/if}
